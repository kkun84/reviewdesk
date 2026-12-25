import { differs, pass, violation } from "@tanstack/oracles"
import { Result } from "effect"
import * as fc from "fast-check"
import { observeOutcome, oracleProperty } from "../layers/test/oracles.ts"
import { findingGuid, rawRun, replyFrom, sampleRun, sampleSarif, toRun, withReplies, type RawRun } from "../layers/test/runs.ts"
import { addReply, editParsedReply, mergeReplies, openCount, parseRunLog, replyIdFrom } from "./replies.ts"
import { notPlannedReason, stateOf } from "./review-run.ts"
import { renderSarif, replyJson, suppressionsJson } from "./write-run.ts"
import {
  AUTHOR_KINDS,
  createReply,
  replyText,
  RESPONSE_ACTION_KINDS,
  versionsOf,
  type AuthorKind,
  type FindingState,
  type Reply,
  type ResponseActionKind
} from "./finding-response.ts"

const ID = "6f9619ff-8b86-4d01-b42d-00c04fc964ff"

const answeredSample = (replies: ReadonlyArray<Reply>): string => renderSarif(withReplies(sampleRun, replies))

interface RawStep {
  readonly kind: AuthorKind
  readonly action: ResponseActionKind
  readonly text: string
}

const STEP_AUTHORS = { person: { name: "suzuki", kind: "person" }, agent: { name: "GitHub Copilot", kind: "agent" } } as const

const rawStep: fc.Arbitrary<RawStep> = fc.record({
  kind: fc.constantFrom(...AUTHOR_KINDS),
  action: fc.constantFrom(...RESPONSE_ACTION_KINDS),
  text: fc.constantFrom("", " ", "直した。", "仕様どおり。")
})

const stepId = (branch: number, at: number): string => replyIdFrom([branch, at, ...Array.from({ length: 14 }, () => 0)])

const stepAt = (id: string, time: string, step: RawStep): ReadonlyArray<Reply> => {
  const created = createReply({ id, time, author: STEP_AUTHORS[step.kind], action: step.action, text: step.text })

  return Result.isSuccess(created) ? [created.success] : []
}

const repliesOf = (steps: ReadonlyArray<RawStep>, timeAt: (at: number) => string, branch = 0): ReadonlyArray<Reply> =>
  steps.flatMap((step, at) => stepAt(stepId(branch, at), timeAt(at), step))

const hourAt = (at: number): string => `2026-12-12T${String(at).padStart(2, "0")}:00:00.000Z`

const STATE_AFTER = { complete: "completed", reopen: "open", dismiss: "not_planned" } as const

const lastChange = (replies: ReadonlyArray<Reply>): Reply | undefined => replies.findLast((reply) => reply.action !== "comment")

const modelState = (replies: ReadonlyArray<Reply>) => {
  const last = lastChange(replies)

  return last === undefined || last.action === "comment" ? "open" : STATE_AFTER[last.action]
}

type Outcome<B, E> = { readonly success: B } | { readonly failure: E }

const outcomeOf = <A, E, B>(result: Result.Result<A, E>, success: (value: A) => B): Outcome<B, E> =>
  Result.isSuccess(result) ? { success: success(result.success) } : { failure: result.failure }

interface Observation {
  readonly checkpoint: string
  readonly value: unknown
}

const isAt =
  (checkpoint: string) =>
  (entry: Observation): boolean =>
    entry.checkpoint === checkpoint

oracleProperty(
  {
    id: "replies/agent-cannot-dismiss",
    law: {
      statement: "エージェントの予定なしとしてのクローズは、指摘の状態や返信の文に関わらず断られ、新しい結果ファイルの文を返さない",
      authority: "docs/review-run-format.md「返信と状態」、skills/reviewdesk-respond/SKILL.md",
      limits: "返信の履歴は、1件ずつの返信として正しいものだけを並べる。状態遷移の決まりは履歴に課さない"
    },
    owns: ["src/core/replies.ts#addReply", "src/core/finding-response.ts#respondToFinding"],
    histories: {
      arbitrary: fc.record({ steps: fc.array(rawStep, { maxLength: 5 }), text: fc.constantFrom("", " ", "仕様どおり。") }),
      runs: 200,
      fixedSeeds: [51],
      states: ["open", "completed", "not_planned"],
      constructed: [
        { name: "対応を求める指摘", enters: ["open"], build: (history) => ({ ...history, steps: [], text: "仕様どおり。" }) },
        {
          name: "完了した指摘",
          enters: ["completed"],
          build: (history) => ({ ...history, steps: [{ kind: "agent" as const, action: "complete" as const, text: "直した。" }] })
        },
        {
          name: "予定なしとしてクローズした指摘",
          enters: ["not_planned"],
          build: (history) => ({ ...history, steps: [{ kind: "person" as const, action: "dismiss" as const, text: "仕様どおり。" }] })
        }
      ]
    },
    resolve: ({ steps, text }) => ({ replies: repliesOf(steps, hourAt), text }),
    model: () => ({ failure: { kind: "AgentCannotDismiss" } }),
    driver: ({ replies, text }, observe) => {
      observe("reach", modelState(replies))
      observeOutcome(observe, "replied", () =>
        outcomeOf(
          addReply(answeredSample(replies), findingGuid(0), {
            id: ID,
            time: hourAt(20),
            author: STEP_AUTHORS.agent,
            action: "dismiss",
            text
          }),
          (added) => added.text
        )
      )
    },
    check: (_plan, observations, expected) => {
      const replied = observations.find(isAt("replied"))?.value

      return replied === undefined
        ? violation("replied", "返信した結果がありません", "refuse")
        : (differs("replied", "refuse", replied, expected) ?? pass)
    }
  },
  [
    {
      name: "エージェントの予定なしを書いてしまう答え",
      law: "refuse",
      history: { constructed: "対応を求める指摘" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "replied" ? { ...entry, value: { success: sampleSarif } } : entry))
    }
  ]
)

oracleProperty(
  {
    id: "review-run/not-planned-suppression",
    law: {
      statement:
        "指摘が予定なしとしてクローズされている時だけ、SARIFのsuppressionsに1件の抑制を書き、その理由は最後に予定なしとした返信の文になる",
      authority: "SARIF 2.1.0 §3.27.23 suppressionsと§3.35 suppression、docs/review-run-format.md「返信と状態」",
      limits: "返信の履歴は、1件ずつの返信として正しいものだけを並べる。状態遷移の決まりは履歴に課さない"
    },
    owns: ["src/core/review-run.ts#stateOf", "src/core/review-run.ts#notPlannedReason", "src/core/write-run.ts#suppressionsJson"],
    histories: {
      arbitrary: fc.array(rawStep, { maxLength: 6 }),
      runs: 300,
      fixedSeeds: [52],
      states: ["not_planned", "comment-after-dismiss", "reopened-after-dismiss"],
      constructed: [
        {
          name: "予定なしとしてクローズした後の返信",
          enters: ["not_planned", "comment-after-dismiss"],
          build: () => [
            { kind: "person" as const, action: "dismiss" as const, text: "仕様どおり。" },
            { kind: "agent" as const, action: "comment" as const, text: "直した。" }
          ]
        },
        {
          name: "予定なしとしてクローズした後の再オープン",
          enters: ["reopened-after-dismiss"],
          build: () => [
            { kind: "person" as const, action: "dismiss" as const, text: "仕様どおり。" },
            { kind: "agent" as const, action: "reopen" as const, text: "" }
          ]
        }
      ]
    },
    resolve: (steps) => repliesOf(steps, hourAt),
    model: (replies) => {
      const last = lastChange(replies)

      return last?.action === "dismiss" ? [{ kind: "external", status: "accepted", justification: last.reason }] : []
    },
    driver: (replies, observe) => {
      const dismissed = replies.findLastIndex((reply) => reply.action === "dismiss")

      if (modelState(replies) === "not_planned") observe("reach", "not_planned")

      if (dismissed >= 0 && replies.slice(dismissed + 1).some((reply) => reply.action === "comment"))
        observe("reach", "comment-after-dismiss")

      if (dismissed >= 0 && replies.slice(dismissed + 1).some((reply) => reply.action === "reopen"))
        observe("reach", "reopened-after-dismiss")

      const suppressions = suppressionsJson({ replies })
      const justified = suppressions.length === 1 && suppressions[0]?.justification === notPlannedReason({ replies })

      observe("agreement", (stateOf({ replies }) === "not_planned") === justified)
      observe("suppressions", suppressions)
    },
    check: (_plan, observations, expected) => {
      if (observations.find(isAt("agreement"))?.value !== true) {
        return violation("suppressions", "予定なしの状態と、理由の付いた1件の抑制が一致しません", "suppression")
      }

      return differs("suppressions", "suppression", observations.find(isAt("suppressions"))?.value, expected) ?? pass
    }
  },
  [
    {
      name: "予定なしの後の返信で抑制を消す答え",
      law: "suppression",
      history: { constructed: "予定なしとしてクローズした後の返信" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "suppressions" ? { ...entry, value: [] } : entry))
    }
  ]
)

interface OpenCountHistory {
  readonly raw: RawRun
  readonly target: number
  readonly kind: AuthorKind
  readonly action: "complete" | "comment"
}

const RAW_STATE = (state: FindingState | undefined, current: FindingState): FindingState => state ?? current

const rawStateOf = (finding: RawRun["findings"][number]): FindingState =>
  (finding.replies ?? []).reduce<FindingState>((current, reply) => RAW_STATE(reply.state, current), "open")

const OPEN_FINDING = {
  criterion: 0,
  file: 0,
  level: "warning" as const,
  message: "変数名が役割を表していない。",
  startLine: 1,
  lines: 0,
  startColumn: undefined,
  width: undefined
}

oracleProperty(
  {
    id: "replies/open-count",
    law: {
      statement:
        "対応を求める指摘を完了にすると、対応を求める指摘の数が1つ減り、状態を変えない返信では数が変わらない。完了にできない指摘は断る",
      authority: "docs/review-run-format.md「返信と状態」",
      limits: "読める実行の、1件の指摘への1件の返信を確かめる"
    },
    owns: ["src/core/replies.ts#addReply", "src/core/replies.ts#openCount"],
    histories: {
      arbitrary: fc.record({
        raw: rawRun.filter((raw) => raw.findings.length > 0),
        target: fc.nat(5),
        kind: fc.constantFrom(...AUTHOR_KINDS),
        action: fc.constantFrom("complete" as const, "comment" as const)
      }),
      runs: 200,
      fixedSeeds: [53],
      states: ["completes-open", "completes-closed", "comments"],
      constructed: [
        {
          name: "対応を求める指摘を完了にする",
          enters: ["completes-open"],
          build: (history): OpenCountHistory => ({
            ...history,
            raw: { ...history.raw, findings: [OPEN_FINDING] },
            target: 0,
            action: "complete"
          })
        },
        {
          name: "完了した指摘をもう一度完了にする",
          enters: ["completes-closed"],
          build: (history): OpenCountHistory => ({
            ...history,
            raw: { ...history.raw, findings: [{ ...OPEN_FINDING, replies: [{ agent: true, text: "直した。", state: "completed" }] }] },
            target: 0,
            action: "complete"
          })
        },
        {
          name: "対応を求める指摘に返信する",
          enters: ["comments"],
          build: (history): OpenCountHistory => ({
            ...history,
            raw: { ...history.raw, findings: [OPEN_FINDING] },
            target: 0,
            action: "comment"
          })
        }
      ]
    },
    resolve: (history: OpenCountHistory) => ({
      ...history,
      raw: { ...history.raw, kind: "paths" as const },
      target: history.target % history.raw.findings.length
    }),
    model: ({ raw, target, action }) => {
      const requiring = raw.findings.filter((finding) => finding.level !== "note" && rawStateOf(finding) === "open").length
      const finding = raw.findings[target] ?? OPEN_FINDING
      const state = rawStateOf(finding)

      if (action === "comment") return { success: requiring }

      if (state !== "open") return { failure: { kind: "InvalidTransition", from: state, action } }

      return { success: requiring - (finding.level === "note" ? 0 : 1) }
    },
    driver: ({ raw, target, kind, action }, observe) => {
      const finding = raw.findings[target] ?? OPEN_FINDING

      if (action === "comment") observe("reach", "comments")
      else observe("reach", rawStateOf(finding) === "open" ? "completes-open" : "completes-closed")
      observeOutcome(observe, "replied", () =>
        outcomeOf(
          Result.flatMap(
            addReply(renderSarif(toRun(raw)), findingGuid(target), {
              id: ID,
              time: hourAt(20),
              author: STEP_AUTHORS[kind],
              action,
              text: "直した。"
            }),
            (added) => parseRunLog(added.text)
          ),
          (written) => openCount(written.run)
        )
      )
    },
    check: (_plan, observations, expected) => {
      const replied = observations.find(isAt("replied"))?.value

      return replied === undefined
        ? violation("replied", "返信した結果がありません", "count")
        : (differs("replied", "count", replied, expected) ?? pass)
    }
  },
  [
    {
      name: "完了にしても数を減らさない答え",
      law: "count",
      history: { constructed: "対応を求める指摘を完了にする" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "replied" ? { ...entry, value: { success: 1 } } : entry))
    }
  ]
)

interface MergeHistory {
  readonly common: ReadonlyArray<RawStep>
  readonly ours: ReadonlyArray<RawStep>
  readonly theirs: ReadonlyArray<RawStep>
  readonly others: ReadonlyArray<RawStep>
}

const minuteAt = (minute: number): string => `2026-12-12T05:${String(minute).padStart(2, "0")}:00.000Z`

const branches = ({ common, ours, theirs, others }: MergeHistory) => {
  const shared = repliesOf(common, hourAt)

  return {
    ours: [...shared, ...repliesOf(ours, minuteAt, 1)],
    theirs: [...shared, ...repliesOf(theirs, minuteAt, 2)],
    others: [...shared, ...repliesOf(others, minuteAt, 3)]
  }
}

const BY_TIME_AND_ID = (left: Reply, right: Reply): number =>
  Date.parse(left.time) - Date.parse(right.time) || (left.id < right.id ? -1 : left.id > right.id ? 1 : 0)

interface Merged {
  readonly replies: ReadonlyArray<unknown>
  readonly state: FindingState
}

const writtenOf = (text: string): Merged => {
  const run = Result.getOrThrow(parseRunLog(text)).run
  const finding = run.findings[0]

  return { replies: (finding?.replies ?? []).map((reply) => replyJson(reply)), state: finding === undefined ? "open" : stateOf(finding) }
}

const mergedText = (local: string, incoming: string): string => Result.getOrThrow(mergeReplies(local, incoming)).text

oracleProperty(
  {
    id: "replies/merge",
    law: {
      statement:
        "同じ実行の結果ファイルの返信を取り込むと、取り込む順と組み方と繰り返しによらず、idで重ねない全ての返信が時刻とidの順に並び、状態も同じになる",
      authority: "docs/review-run-format.md「返信と状態」、docs/design.md「ビューア」の結果ファイルの取り込み",
      limits: "同じidの返信は同じ内容にする。内容の違う同じidの競合は、別のテストで確かめる。状態遷移の決まりは、取り込んだ履歴に課さない"
    },
    owns: ["src/core/replies.ts#mergeReplies", "src/core/replies.ts#mergeReplyLists"],
    histories: {
      arbitrary: fc.record({
        common: fc.array(rawStep, { maxLength: 3 }),
        ours: fc.array(rawStep, { maxLength: 3 }),
        theirs: fc.array(rawStep, { maxLength: 3 }),
        others: fc.array(rawStep, { maxLength: 3 })
      }),
      runs: 150,
      fixedSeeds: [54],
      states: ["both-added", "nothing-added"],
      constructed: [
        {
          name: "両方で同じ時刻に返信を足した",
          enters: ["both-added"],
          build: (): MergeHistory => ({
            common: [{ kind: "agent", action: "complete", text: "直した。" }],
            ours: [{ kind: "person", action: "reopen", text: "" }],
            theirs: [{ kind: "person", action: "comment", text: "仕様どおり。" }],
            others: [{ kind: "person", action: "comment", text: "直した。" }]
          })
        },
        {
          name: "どちらも足していない",
          enters: ["nothing-added"],
          build: (): MergeHistory => ({ common: [], ours: [], theirs: [], others: [] })
        }
      ]
    },
    resolve: branches,
    model: ({ ours, theirs, others }): Merged => {
      const byId = new Map([...ours, ...theirs, ...others].map((reply) => [reply.id, reply]))
      const sorted = [...byId.values()].toSorted(BY_TIME_AND_ID)

      return { replies: sorted.map((reply) => replyJson(reply)), state: modelState(sorted) }
    },
    driver: ({ ours, theirs, others }, observe) => {
      const shared = ours.filter((reply) => theirs.includes(reply)).length
      const [a, b, c] = [answeredSample(ours), answeredSample(theirs), answeredSample(others)]

      if (ours.length > shared && theirs.length > shared) observe("reach", "both-added")

      if (ours.length === shared && theirs.length === shared) observe("reach", "nothing-added")

      observeOutcome(observe, "(a+b)+c", () => writtenOf(mergedText(mergedText(a, b), c)))
      observeOutcome(observe, "a+(b+c)", () => writtenOf(mergedText(a, mergedText(b, c))))
      observeOutcome(observe, "(c+b)+a", () => writtenOf(mergedText(mergedText(c, b), a)))
      observeOutcome(observe, "x+x", () => {
        const merged = mergedText(mergedText(a, b), c)

        return writtenOf(mergedText(merged, merged))
      })
    },
    check: (_plan, observations, expected) =>
      differs("(a+b)+c", "merge", observations.find(isAt("(a+b)+c"))?.value, expected) ??
      differs("a+(b+c)", "associative", observations.find(isAt("a+(b+c)"))?.value, expected) ??
      differs("(c+b)+a", "commutative", observations.find(isAt("(c+b)+a"))?.value, expected) ??
      differs("x+x", "idempotent", observations.find(isAt("x+x"))?.value, expected) ??
      pass
  },
  [
    {
      name: "取り込む順で返信が変わる答え",
      law: "commutative",
      history: { constructed: "両方で同じ時刻に返信を足した" },
      corrupt: (trace, { ours }) =>
        trace.map((entry) =>
          entry.checkpoint === "(c+b)+a"
            ? { ...entry, value: { replies: ours.map((reply) => replyJson(reply)), state: modelState(ours) } }
            : entry
        )
    },
    {
      name: "組み方で返信を失う答え",
      law: "associative",
      history: { constructed: "両方で同じ時刻に返信を足した" },
      corrupt: (trace, { theirs }) =>
        trace.map((entry) =>
          entry.checkpoint === "a+(b+c)"
            ? { ...entry, value: { replies: theirs.map((reply) => replyJson(reply)), state: modelState(theirs) } }
            : entry
        )
    },
    {
      name: "同じファイルの取り込みで返信を重ねる答え",
      law: "idempotent",
      history: { constructed: "両方で同じ時刻に返信を足した" },
      corrupt: (trace, { ours }) =>
        trace.map((entry) =>
          entry.checkpoint === "x+x"
            ? { ...entry, value: { replies: [...ours, ...ours].map((reply) => replyJson(reply)), state: "open" } }
            : entry
        )
    }
  ]
)

interface RawEdit {
  readonly minute: number
  readonly text: string
}

type EditBranch = ReadonlyArray<RawEdit>

type RawBranch = ReadonlyArray<string | null>

interface Branches {
  readonly ours: RawBranch
  readonly theirs: RawBranch
  readonly others: RawBranch
}

const FIRST_TEXT = "書いた文"

const rawBranch: fc.Arbitrary<RawBranch> = fc.array(fc.constantFrom(null, FIRST_TEXT, "直した文", "もう一度直した文"), { maxLength: 4 })

const branchText = (edits: EditBranch): string =>
  edits.reduce(
    (text, edit) =>
      Result.getOrThrow(
        editParsedReply(Result.getOrThrow(parseRunLog(text)), findingGuid(0), ID, {
          editor: STEP_AUTHORS.person,
          time: minuteAt(edit.minute),
          text: edit.text
        })
      ).text,
    answeredSample([replyFrom({ id: ID, time: minuteAt(0), author: STEP_AUTHORS.person, action: "dismiss", text: FIRST_TEXT })])
  )

const versionsIn = (text: string) => {
  const [finding] = Result.getOrThrow(parseRunLog(text)).run.findings
  const [reply] = finding?.replies ?? []

  return reply === undefined || finding === undefined
    ? undefined
    : { versions: versionsOf(reply), text: replyText(reply), reason: notPlannedReason(finding) }
}

const recorded = (branch: RawBranch): EditBranch => {
  const kept: Array<RawEdit> = []

  for (const [at, text] of branch.entries()) {
    if (text !== null && text !== (kept.at(-1)?.text ?? FIRST_TEXT)) kept.push({ minute: at + 1, text })
  }

  return kept
}

const editedBranches = ({ ours, theirs, others }: Branches) => ({
  ours: recorded(ours),
  theirs: recorded(theirs),
  others: recorded(others)
})

const REACHED = ["not-edited", "one-edited", "both-edited"] as const

oracleProperty(
  {
    id: "replies/merge-versions",
    law: {
      statement:
        "同じ返信を別々に編集した結果ファイルを取り込むと、取り込む順と組み方と繰り返しによらず、全ての文が時刻の順に残り、最後に書いた文がその返信の文と予定なしの理由になる",
      authority: "docs/review-run-format.md「返信と状態」",
      limits: "編集は1人の1件の返信にする。編集の時刻は分の単位で、同じ分に違う文を書くことがある"
    },
    owns: ["src/core/finding-response.ts#mergeVersions", "src/core/replies.ts#editParsedReply"],
    histories: {
      arbitrary: fc.record({ ours: rawBranch, theirs: rawBranch, others: rawBranch }),
      runs: 150,
      fixedSeeds: [55],
      states: REACHED,
      constructed: [
        {
          name: "両方で同じ時刻に違う文に編集した",
          enters: ["both-edited"],
          build: (): Branches => ({
            ours: ["直した文"],
            theirs: ["もう一度直した文"],
            others: [null, "直した文"]
          })
        },
        {
          name: "片方だけで編集した",
          enters: ["one-edited"],
          build: (): Branches => ({ ours: [], theirs: ["直した文"], others: [] })
        },
        { name: "編集していない", enters: ["not-edited"], build: (): Branches => ({ ours: [], theirs: [], others: [] }) }
      ]
    },
    resolve: editedBranches,
    model: ({ ours, theirs, others }) => {
      const edits = new Map([...ours, ...theirs, ...others].map((edit) => [`${edit.minute} ${edit.text}`, edit]))
      const versions = [{ minute: 0, text: FIRST_TEXT }, ...[...edits].toSorted(([a], [b]) => (a < b ? -1 : 1)).map(([, edit]) => edit)]
      const last = versions.at(-1)?.text

      return {
        versions: versions.map(({ minute, text }) => ({ time: minuteAt(minute), text })),
        text: last,
        reason: last
      }
    },
    driver: ({ ours, theirs, others }, observe) => {
      const [a, b, c] = [branchText(ours), branchText(theirs), branchText(others)]

      observe("reach", REACHED[[ours, theirs].filter((edits) => edits.length > 0).length] ?? "not-edited")
      observeOutcome(observe, "(a+b)+c", () => versionsIn(mergedText(mergedText(a, b), c)))
      observeOutcome(observe, "a+(b+c)", () => versionsIn(mergedText(a, mergedText(b, c))))
      observeOutcome(observe, "(c+b)+a", () => versionsIn(mergedText(mergedText(c, b), a)))
      observeOutcome(observe, "x+x", () => {
        const merged = mergedText(mergedText(a, b), c)

        return versionsIn(mergedText(merged, merged))
      })
    },
    check: (_plan, observations, expected) =>
      differs("(a+b)+c", "merge", observations.find(isAt("(a+b)+c"))?.value, expected) ??
      differs("a+(b+c)", "associative", observations.find(isAt("a+(b+c)"))?.value, expected) ??
      differs("(c+b)+a", "commutative", observations.find(isAt("(c+b)+a"))?.value, expected) ??
      differs("x+x", "idempotent", observations.find(isAt("x+x"))?.value, expected) ??
      pass
  },
  [
    {
      name: "取り込む順で最後の文が変わる答え",
      law: "commutative",
      history: { constructed: "両方で同じ時刻に違う文に編集した" },
      corrupt: (trace) =>
        trace.map((entry) =>
          entry.checkpoint === "(c+b)+a" ? { ...entry, value: { previous: [], text: FIRST_TEXT, reason: FIRST_TEXT } } : entry
        )
    }
  ]
)
