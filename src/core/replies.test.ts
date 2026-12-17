import { Result } from "effect"
import { assert, describe, expect, it } from "vitest"
import { findingGuid, replyFrom, sampleRun, toRun } from "../layers/test/runs.ts"
import type { Reply, ReplyInput } from "./finding-response.ts"
import { array, object, parseJson, type JsonObject } from "./json-reader.ts"
import { parseSarif } from "./parse-run.ts"
import { addReply, findingViews, mergeReplies, openCount } from "./replies.ts"
import { notPlannedReason, renderSarif, replyJson, stateOf, suppressionsJson, type ReviewRun } from "./review-run.ts"

const finding = (level: "error" | "warning" | "note") => ({
  criterion: 0,
  file: 0,
  level,
  message: "m",
  startLine: 1,
  lines: 0,
  startColumn: undefined,
  width: undefined
})

const threeLevels = toRun({
  kind: "paths",
  successful: true,
  criteria: ["naming"],
  files: ["src/app/main.c"],
  findings: [finding("error"), finding("warning"), finding("note")]
})

const completing: ReplyInput = {
  time: "2026-12-13T01:00:00.000Z",
  author: { name: "GitHub Copilot", kind: "agent" },
  action: "complete",
  text: "直した。"
}

const dismissing: ReplyInput = {
  time: "2026-12-13T02:00:00.000Z",
  author: { name: "suzuki", kind: "person" },
  action: "dismiss",
  text: "仕様どおり。"
}

const reopening: ReplyInput = {
  time: "2026-12-13T03:00:00.000Z",
  author: { name: "suzuki", kind: "person" },
  action: "reopen",
  text: "やはり直す。"
}

const commenting: ReplyInput = {
  time: "2026-12-13T00:30:00.000Z",
  author: { name: "tanaka", kind: "person" },
  action: "comment",
  text: "どの変数のこと？"
}

const completed = replyFrom(completing)
const notPlanned = replyFrom(dismissing)
const reopened = replyFrom(reopening)
const comment = replyFrom(commenting)

const answeredSample = (replies: ReadonlyArray<Reply>): string =>
  renderSarif({ ...sampleRun, findings: sampleRun.findings.map((sample) => ({ ...sample, replies })) })

const read = (text: string): ReviewRun => {
  const parsed = parseSarif(text)
  assert(parsed.ok)

  return parsed.run
}

const added = (text: string, guid: string, input: ReplyInput): string => Result.getOrThrow(addReply(text, guid, input)).text

const runOf = (text: string): { readonly log: JsonObject; readonly run: JsonObject; readonly results: ReadonlyArray<JsonObject> } =>
  Result.getOrThrow(
    Result.gen(function* () {
      const log = yield* object(yield* parseJson(text, "結果ファイル"), "結果ファイル")
      const run = yield* object((yield* array(log["runs"], "runs"))[0], "runs[0]")
      const results = yield* Result.all((yield* array(run["results"], "results")).map((result) => object(result, "result")))

      return { log, run, results }
    })
  )

const logOf = (text: string): JsonObject => runOf(text).log

const resultsOf = (text: string): ReadonlyArray<JsonObject> => runOf(text).results

const withoutResults = (text: string): JsonObject => {
  const {
    log,
    run: { results: _results, ...run }
  } = runOf(text)

  return { ...log, runs: [run] }
}

const edit = (text: string, change: (parts: ReturnType<typeof runOf>) => JsonObject): string => JSON.stringify(change(runOf(text)))

const withoutProperties = ({ properties: _properties, ...result }: JsonObject): JsonObject => result

describe("addReply", () => {
  const sample = renderSarif(sampleRun)
  const guid = findingGuid(0)

  it("返信を指摘の末尾に足し、最後に状態を変えた返信を指摘の状態にする", () => {
    const run = read(added(added(added(added(sample, guid, commenting), guid, completing), guid, reopening), guid, dismissing))
    const target = run.findings[0]
    assert(target !== undefined)

    expect(target.replies).toEqual([comment, completed, reopened, notPlanned])
    expect(stateOf(target)).toBe("not_planned")
    expect(notPlannedReason(target)).toBe("仕様どおり。")
  })

  it("予定なしとしてクローズした時だけ、理由を抑制としてsuppressionsに書く", () => {
    const notPlannedText = added(sample, guid, dismissing)
    expect(resultsOf(notPlannedText).map((result) => result["suppressions"])).toEqual([
      [{ kind: "external", status: "accepted", justification: "仕様どおり。" }]
    ])

    expect(resultsOf(added(notPlannedText, guid, reopening)).map((result) => result["suppressions"])).toEqual([[]])
  })

  it("返信と抑制のほかは、結果ファイルを変えない", () => {
    const after = added(sample, guid, completing)

    expect(withoutResults(after)).toEqual(withoutResults(sample))
    expect(resultsOf(after).map((result) => withoutProperties(result))).toEqual(
      resultsOf(sample).map((result) => withoutProperties(result))
    )
  })

  it("返信の宛先でない指摘は、結果ファイルの中で1文字も変えない", () => {
    const text = renderSarif(threeLevels)

    expect(resultsOf(added(text, findingGuid(1), completing))).toEqual([resultsOf(text)[0], expect.anything(), resultsOf(text)[2]])
  })

  it("指摘のほかの独自の項目と、2つ目の実行を残す", () => {
    const extended = edit(sample, ({ log, run, results }) => ({
      ...log,
      runs: [
        { ...run, results: results.map((result) => ({ ...result, properties: { tags: ["x"], reviewRun: { note: "y" } } })) },
        { tool: { driver: { name: "other" } } }
      ]
    }))

    const after = logOf(added(added(extended, guid, commenting), guid, completing))

    expect(after["runs"]).toEqual([
      expect.objectContaining({
        results: [
          expect.objectContaining({
            properties: {
              tags: ["x"],
              reviewRun: { note: "y", replies: [replyJson(comment), replyJson(completed)] }
            }
          })
        ]
      }),
      { tool: { driver: { name: "other" } } }
    ])
  })

  it("指摘のreviewRunがオブジェクトでなければ、返信の列だけを持つオブジェクトに置き換える", () => {
    const odd = edit(sample, ({ log, run, results }) => ({
      ...log,
      runs: [{ ...run, results: results.map((result) => ({ ...result, properties: { reviewRun: "x" } })) }]
    }))

    expect(resultsOf(added(odd, guid, completing))[0]).toMatchObject({ properties: { reviewRun: { replies: [replyJson(completed)] } } })
    expect(resultsOf(added(odd, guid, completing))[0]).not.toHaveProperty("properties.reviewRun.0")
  })

  it("書き換えた文と、その文を読んだ実行と、足した返信を返す", () => {
    const rewritten = Result.getOrThrow(addReply(sample, guid, completing))

    expect(rewritten.run).toEqual(read(rewritten.text))
    expect(rewritten.reply).toStrictEqual(completed)
  })
})

describe("addReply の書かない返信", () => {
  const sample = renderSarif(sampleRun)
  const guid = findingGuid(0)

  it("結果ファイルに無いguidには返信を足さない", () => {
    expect(addReply(sample, findingGuid(5), completing)).toStrictEqual(
      Result.fail({ kind: "InvalidResult", reason: `guid: 結果ファイルにこの指摘がありません(${findingGuid(5)})` })
    )
  })

  it("理由の無い予定なしとしてのクローズは書かない", () => {
    expect(addReply(sample, guid, { ...dismissing, text: " " })).toStrictEqual(Result.fail({ kind: "EmptyText", action: "dismiss" }))
  })

  it("エージェントの予定なしとしてのクローズは書かない", () => {
    expect(addReply(sample, guid, { ...dismissing, author: { name: "GitHub Copilot", kind: "agent" } })).toStrictEqual(
      Result.fail({ kind: "AgentCannotDismiss" })
    )
  })

  it("今の状態から移れない状態には変えない", () => {
    const closed = added(sample, guid, completing)

    expect([addReply(sample, guid, reopening), addReply(closed, guid, completing), addReply(closed, guid, dismissing)]).toStrictEqual([
      Result.fail({ kind: "InvalidTransition", from: "open", action: "reopen" }),
      Result.fail({ kind: "InvalidTransition", from: "completed", action: "complete" }),
      Result.fail({ kind: "InvalidTransition", from: "completed", action: "dismiss" })
    ])
  })

  it("読めない結果ファイルには返信を足さず、結果ファイルのどこが読めないかを返す", () => {
    const notJson = Result.getOrThrow(Result.flip(parseJson("{", "結果ファイル")))

    expect([addReply("{", guid, completing), addReply("1", guid, completing)]).toStrictEqual([
      Result.fail({ kind: "InvalidResult", reason: notJson }),
      Result.fail({ kind: "InvalidResult", reason: "結果ファイル: オブジェクトではありません" })
    ])
  })
})

describe("mergeReplies", () => {
  const sample = renderSarif(sampleRun)
  const guid = findingGuid(0)

  it("両方の返信を重ねずに合わせ、時刻の順に並べる", () => {
    const local = added(added(sample, guid, commenting), guid, dismissing)
    const incoming = added(added(sample, guid, commenting), guid, completing)
    const target = Result.getOrThrow(mergeReplies(local, incoming)).run.findings[0]
    assert(target !== undefined)

    expect(target.replies).toEqual([comment, completed, notPlanned])
    expect(stateOf(target)).toBe("not_planned")
  })

  it("時刻の順に並べ、同じ時刻なら手元の返信を先にする", () => {
    const late = replyFrom({ ...commenting, time: "2026-12-13T05:00:00.000Z", text: "後で見る。" })
    const sameTime = replyFrom({ ...completing, text: "取り込む側の返信" })
    const local = answeredSample([completed, late])
    const incoming = answeredSample([comment, sameTime, notPlanned])
    const target = Result.getOrThrow(mergeReplies(local, incoming)).run.findings[0]

    expect(target?.replies).toEqual([comment, completed, sameTime, notPlanned, late])
  })

  it("秒の小数の有無が違っても、文字の順ではなく時刻の順に並べる", () => {
    const whole = replyFrom({ ...commenting, time: "2026-12-13T04:00:01Z", text: "1秒ちょうど" })
    const fraction = replyFrom({ ...commenting, time: "2026-12-13T04:00:01.500Z", text: "1.5秒" })
    const merged = mergeReplies(answeredSample([fraction]), answeredSample([whole]))

    expect(Result.getOrThrow(merged).run.findings[0]?.replies).toEqual([whole, fraction])
  })

  it("指摘の数が同じでも、guidが違えば合わせない", () => {
    const other = sample.replace(guid, findingGuid(7))

    expect(mergeReplies(sample, other)).toStrictEqual(Result.fail("results: 指摘のguidの並びが違うので、別の実行の結果ファイルです"))
  })

  it("読めない結果ファイルは、手元と取り込む側のどちらかを書いて合わせない", () => {
    expect([mergeReplies("{", sample), mergeReplies(sample, "{")].map((merged) => Result.flip(merged))).toStrictEqual([
      Result.succeed(expect.stringMatching(/^手元の結果ファイル: /u)),
      Result.succeed(expect.stringMatching(/^取り込む結果ファイル: /u))
    ])
  })

  it("指摘のguidの並びが違う結果ファイルは合わせない", () => {
    expect(mergeReplies(sample, renderSarif(threeLevels))).toStrictEqual(
      Result.fail("results: 指摘のguidの並びが違うので、別の実行の結果ファイルです")
    )
  })
})

describe("openCount", () => {
  const text = renderSarif(threeLevels)

  it("対応を求めるのはerrorとwarningで、noteは数えない", () => {
    expect(openCount(read(text))).toBe(2)
  })

  it("クローズした指摘は数えない", () => {
    const answered = added(added(text, findingGuid(0), completing), findingGuid(1), dismissing)

    expect(openCount(read(answered))).toBe(0)
  })

  it("再オープンした指摘はまた数える", () => {
    const answered = added(added(text, findingGuid(0), completing), findingGuid(0), reopening)

    expect(openCount(read(answered))).toBe(2)
  })
})

describe("指摘の状態", () => {
  it("状態を変えない返信は、その前の状態を保つ", () => {
    expect([stateOf({ replies: [] }), stateOf({ replies: [notPlanned, comment] })]).toStrictEqual(["open", "not_planned"])
  })

  it("予定なしとしてクローズした理由は、今の状態がクローズ(予定なし)の時だけある", () => {
    expect([notPlannedReason({ replies: [notPlanned, comment] }), notPlannedReason({ replies: [notPlanned, reopened] })]).toStrictEqual([
      "仕様どおり。",
      undefined
    ])
    expect([
      suppressionsJson({ replies: [completed] }),
      suppressionsJson({ replies: [notPlanned, replyFrom({ ...dismissing, text: "最後の理由" })] })
    ]).toStrictEqual([[], [{ kind: "external", status: "accepted", justification: "最後の理由" }]])
  })
})

describe("findingViews", () => {
  const spanning = toRun({
    kind: "paths",
    successful: true,
    criteria: ["naming"],
    files: ["src/app/main.c"],
    findings: [finding("error"), { ...finding("note"), startLine: 3, lines: 2 }]
  })

  it("指摘ごとに、ファイル、行の範囲、観点、重さ、文、状態、返信を並べる", () => {
    const answered = read(added(added(renderSarif(spanning), findingGuid(0), commenting), findingGuid(0), dismissing))

    expect(findingViews(answered)).toStrictEqual([
      {
        guid: findingGuid(0),
        file: "src/app/main.c",
        workspaceFile: "src/app/main.c",
        startLine: 1,
        endLine: 1,
        criterion: "naming",
        level: "error",
        message: "m",
        state: "not_planned",
        reason: dismissing.text,
        requiresAction: false,
        replies: [comment, notPlanned]
      },
      {
        guid: findingGuid(1),
        file: "src/app/main.c",
        workspaceFile: "src/app/main.c",
        startLine: 3,
        endLine: 5,
        criterion: "naming",
        level: "note",
        message: "m",
        state: "open",
        requiresAction: false,
        replies: []
      }
    ])
  })

  const diffRun = (afterRevision: boolean) =>
    toRun({
      kind: "diff",
      successful: true,
      criteria: ["naming"],
      files: ["src/app/main.c"],
      afterRevision,
      workingTree: "packages/app",
      findings: [finding("error")]
    })

  it("差分のレビューで変更後が作業ツリーなら、作業ツリーの根から辿ったワークスペースのファイルを示す", () => {
    const [view] = findingViews(read(renderSarif(diffRun(false))))

    expect([view?.file, view?.workspaceFile]).toStrictEqual(["src/app/main.c", "packages/app/src/app/main.c"])
  })

  it("差分のレビューで変更後がコミットかリビジョンなら、ワークスペースのファイルを示さない", () => {
    const [view] = findingViews(read(renderSarif(diffRun(true))))

    expect(view).not.toHaveProperty("workspaceFile")
  })

  it("今のファイルを渡すと、指摘の行が今のファイルのどこにあるか、古い指摘か、ファイルが消えたかを示す", () => {
    const run = read(renderSarif(threeLevels))
    const anchors = (current?: string) => findingViews(run, new Map([["src/app/main.c", current]]))[0]?.anchor

    expect(anchors("// src/app/main.c\n")).toStrictEqual({ kind: "current", startLine: 1, endLine: 1 })
    expect(anchors("#include <stdio.h>\n// src/app/main.c\n")).toStrictEqual({ kind: "current", startLine: 2, endLine: 2 })
    expect(anchors("// 書き換えた\n")).toStrictEqual({ kind: "outdated" })
    expect(anchors()).toStrictEqual({ kind: "deleted" })
    expect(findingViews(run, new Map([["src/other.c", ""]]))[0]).not.toHaveProperty("anchor")
  })

  it("オープンのerrorとwarningには対応を求める", () => {
    expect(findingViews(read(renderSarif(threeLevels))).map((view) => view.requiresAction)).toStrictEqual([true, true, false])
  })
})

describe("findingViews の修正案", () => {
  it("修正案のある指摘は修正案も示す", () => {
    const fixed = toRun({
      kind: "paths",
      successful: true,
      criteria: ["naming"],
      files: ["src/app/main.c"],
      findings: [{ ...finding("error"), fix: { description: "消す", lines: 0 } }]
    })

    expect(findingViews(read(renderSarif(fixed)))[0]?.fix).toStrictEqual({ description: "消す", lines: [] })
  })
})
