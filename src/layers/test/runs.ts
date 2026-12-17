import { Result } from "effect"
import * as fc from "fast-check"
import { guidFromBytes } from "../../core/assemble.ts"
import { actionOfState, createReply, type FindingState, type Reply, type ReplyInput } from "../../core/finding-response.ts"
import type { Fix } from "../../core/fix.ts"
import { isWithin } from "../../core/paths.ts"
import { renderSarif, sortChanges } from "../../core/review-run.ts"
import type {
  Artifact,
  CriterionDocument,
  DiffChange,
  DiffInfo,
  DiffPair,
  DiffStatus,
  Region,
  ReviewKind,
  ReviewRun
} from "../../core/review-run.ts"

export type RawStatus = DiffStatus | "unchanged"

export interface RawRun {
  readonly kind: ReviewKind
  readonly successful: boolean
  readonly criteria: ReadonlyArray<string>
  readonly files: ReadonlyArray<string>
  readonly statuses?: ReadonlyArray<RawStatus>
  readonly listed?: ReadonlyArray<RawListed>
  readonly afterRevision?: boolean
  readonly workingTree?: string
  readonly findings: ReadonlyArray<{
    readonly criterion: number
    readonly file: number
    readonly level: "error" | "warning" | "note"
    readonly message: string
    readonly startLine: number
    readonly lines: number
    readonly startColumn: number | undefined
    readonly width: number | undefined
    readonly replies?: ReadonlyArray<RawReply>
    readonly fix?: RawFix
  }>
}

interface RawListed {
  readonly path: string
  readonly status: DiffStatus
}

interface RawReply {
  readonly agent: boolean
  readonly text: string
  readonly state: FindingState | undefined
}

const REPLY_TEXTS = ["", " ", "直した。", "仕様どおりなので直さない。{0}も文字のまま", "改行を\n含む"]

const rawReply: fc.Arbitrary<RawReply> = fc
  .record({
    agent: fc.boolean(),
    text: fc.constantFrom(...REPLY_TEXTS),
    state: fc.constantFrom<FindingState | undefined>(undefined, "open", "completed", "not_planned")
  })
  .filter((raw) => !(raw.agent && raw.state === "not_planned"))

const replyText = (raw: RawReply): string =>
  raw.text.trim() === "" && (raw.state === undefined || raw.state === "not_planned") ? "理由" : raw.text

export const findingGuid = (at: number): string => guidFromBytes(Array.from({ length: 16 }, (_, byte) => (at * 16 + byte) % 256))

export const replyFrom = (input: ReplyInput): Reply => Result.getOrThrow(createReply(input))

const replyOf = (raw: RawReply, at: number): Reply =>
  replyFrom({
    time: `2026-12-12T0${at % 10}:00:00.000Z`,
    author: raw.agent ? { name: "GitHub Copilot", kind: "agent" } : { name: "suzuki", kind: "person" },
    action: actionOfState(raw.state),
    text: replyText(raw)
  })

const PATHS = ["src/app/main.c", "src/app/util.c", "src/lib/a b.ts", "README.md", "日本語/ファイル.txt", "deep/x/y/z.py"]
const MESSAGES = ["変数名が役割を表していない。", "if (a) { b }や{0}、{{を含む", "emoji 🙂 と結合文字 é", "改行を\n含む"]

const FIX_LINES: ReadonlyArray<ReadonlyArray<string>> = [
  [],
  [""],
  ["  return count {0};"],
  ["if (a) {", "  b();", "}", ""],
  ["emoji 🙂 と結合文字 é"]
]

interface RawFix {
  readonly description: string
  readonly lines: number
}

const rawFix: fc.Arbitrary<RawFix> = fc.record({
  description: fc.constantFrom(...MESSAGES),
  lines: fc.nat(FIX_LINES.length - 1)
})

const fixOf = (raw: RawFix): Fix => ({ description: raw.description, lines: FIX_LINES[raw.lines] ?? [] })

export const rawRun: fc.Arbitrary<RawRun> = fc.record({
  kind: fc.constantFrom<ReviewKind>("paths", "diff"),
  successful: fc.boolean(),
  criteria: fc.uniqueArray(fc.constantFrom("naming", "security/input", "perf", "a-b_c"), { minLength: 1, maxLength: 3 }),
  files: fc.uniqueArray(fc.constantFrom(...PATHS), { minLength: 1, maxLength: 4 }),
  statuses: fc.array(fc.constantFrom<RawStatus>("added", "deleted", "modified", "renamed", "copied", "unchanged"), {
    minLength: 4,
    maxLength: 4
  }),
  listed: fc.uniqueArray(
    fc.record({
      path: fc.constantFrom("src/clean.c", "src/sub/no findings.md", "src/日本語.txt"),
      status: fc.constantFrom<DiffStatus>("added", "deleted", "modified", "renamed", "copied")
    }),
    { maxLength: 3, selector: (listed) => listed.path }
  ),
  afterRevision: fc.boolean(),
  findings: fc.array(
    fc.record(
      {
        criterion: fc.nat(10),
        file: fc.nat(10),
        level: fc.constantFrom("error", "warning", "note"),
        message: fc.constantFrom(...MESSAGES),
        startLine: fc.integer({ min: 1, max: 200 }),
        lines: fc.nat(2),
        startColumn: fc.option(fc.integer({ min: 1, max: 80 }), { nil: undefined }),
        width: fc.option(fc.nat(20), { nil: undefined }),
        replies: fc.array(rawReply, { maxLength: 3 }),
        fix: rawFix
      },
      { requiredKeys: ["criterion", "file", "level", "message", "startLine", "lines", "startColumn", "width"] }
    ),
    { maxLength: 6 }
  )
})

const region = (finding: RawRun["findings"][number]): Region => {
  const endLine = finding.startLine + finding.lines

  return {
    startLine: finding.startLine,
    ...(finding.startColumn === undefined ? {} : { startColumn: finding.startColumn }),
    ...(finding.lines === 0 ? {} : { endLine }),
    ...(finding.width === undefined ? {} : { endColumn: (finding.lines === 0 ? (finding.startColumn ?? 1) : 1) + finding.width })
  }
}

const SNAPSHOT_LINES = 210

export const contentsOf = (path: string): string =>
  [`// ${path}`, ...Array.from({ length: SNAPSHOT_LINES - 1 }, (_, at) => `line ${at + 2}`), ""].join("\n")

interface Layout {
  readonly artifacts: ReadonlyArray<Artifact>
  readonly pairs: ReadonlyArray<DiffPair>
  readonly changes: ReadonlyArray<DiffChange>
}

const changeOf = (status: DiffStatus, path: string): DiffChange => {
  if (status === "added") return { status, before: null, after: path }

  if (status === "deleted") return { status, before: path, after: null }

  return { status, before: status === "modified" ? path : `old/${path}`, after: path }
}

const layout = (raw: RawRun): Layout => {
  if (raw.kind !== "diff") {
    return { artifacts: raw.files.map((path) => ({ side: undefined, path, contents: contentsOf(path) })), pairs: [], changes: [] }
  }

  const artifacts: Array<Artifact> = []

  const push = (name: "before" | "after", path: string): number => {
    artifacts.push({ side: name, path, contents: contentsOf(`${name}/${path}`) })

    return artifacts.length - 1
  }

  const pairs = raw.files.flatMap((path, at): ReadonlyArray<DiffPair> => {
    const status = raw.statuses?.[at] ?? "added"

    if (status === "unchanged") {
      push("after", path)

      return []
    }

    if (status === "added") return [{ status, before: null, after: push("after", path) }]

    if (status === "deleted") {
      push("before", path)

      return []
    }

    const before = push("before", status === "modified" ? path : `old/${path}`)

    return [{ status, before, after: push("after", path) }]
  })

  const reviewed = raw.files.flatMap((path, at): ReadonlyArray<DiffChange> => {
    const status = raw.statuses?.[at] ?? "added"

    return status === "unchanged" ? [] : [changeOf(status, path)]
  })

  const listed = (raw.listed ?? []).map((item) => changeOf(item.status, item.path))

  return { artifacts, pairs, changes: sortChanges([...reviewed, ...listed]) }
}

const REPOSITORY = "https://github.com/example/app.git"

const BEFORE = {
  label: "v1.0",
  revision: { repositoryUri: REPOSITORY, revisionId: "1111111111111111111111111111111111111111" }
}

const states = (afterRevision: boolean, workingTree: string): Omit<DiffInfo, "pairs" | "changes"> =>
  afterRevision
    ? {
        before: BEFORE,
        after: {
          label: "main",
          revision: { repositoryUri: REPOSITORY, revisionId: "2222222222222222222222222222222222222222", branch: "main" }
        }
      }
    : { before: BEFORE, after: { workingTree, label: "作業ツリー" } }

const FENCE = "`".repeat(4)

const documentOf = (id: string): CriterionDocument => ({
  fullDescription: `${id}の観点で問題を探す。{0}のような波括弧も文字のまま書く。`,
  ...(id === "naming" ? { helpUri: "https://example.com/rules/naming" } : {}),
  body: id === "naming" ? `# 観点 naming\n\n${FENCE}c\nif (a) { b }\n${FENCE}\n` : `# 観点 ${id}\n\n本文\n`
})

const pathsRun = <R extends object>(record: R, raw: RawRun) => {
  const targets = [
    { path: "src", directory: true },
    ...raw.files
      .slice(0, 1)
      .filter((path) => !isWithin(path, "src"))
      .map((path) => ({ path, directory: false }))
  ].toSorted((left, right) => (left.path < right.path ? -1 : 1))

  const files = [...raw.files, ...(raw.listed ?? []).map((item) => item.path)].filter((path) =>
    targets.some((target) => isWithin(path, target.path))
  )

  return { ...record, kind: "paths" as const, targets, files: files.toSorted() }
}

export const toRun = (raw: RawRun): ReviewRun => {
  const { artifacts, pairs, changes } = layout(raw)
  const findable = artifacts.flatMap((artifact, at) => (artifact.side === "before" ? [] : [at]))

  const record = {
    tool: { name: "swarm-review", version: "0.1.0" },
    criteriaFolder: "review-criteria",
    startTime: "2026-12-11T08:13:00.000Z",
    endTime: "2026-12-11T08:21:40.000Z",
    successful: raw.successful,
    criteria: raw.criteria.map((id, at) => ({
      id,
      shortDescription: `観点 ${id}`,
      completed: raw.successful || at > 0,
      document: documentOf(id)
    })),
    artifacts,
    findings: (findable.length === 0 ? [] : raw.findings).map((finding, at) =>
      Object.assign(
        {
          guid: findingGuid(at),
          criterionId: raw.criteria[finding.criterion % raw.criteria.length] ?? "",
          level: finding.level,
          message: finding.message,
          artifactIndex: findable[finding.file % findable.length] ?? 0,
          region: region(finding),
          replies: (finding.replies ?? []).map((reply, index) => replyOf(reply, index))
        },
        finding.fix === undefined ? {} : { fix: fixOf(finding.fix) }
      )
    )
  }

  return raw.kind === "diff"
    ? { ...record, kind: raw.kind, diff: { ...states(raw.afterRevision === true, raw.workingTree ?? ""), changes, pairs } }
    : pathsRun(record, raw)
}

export const sampleRun: ReviewRun = toRun({
  kind: "paths",
  successful: true,
  criteria: ["naming"],
  files: ["src/app/main.c", "src/app/clean.c"],
  findings: [
    {
      criterion: 0,
      file: 0,
      level: "warning",
      message: "変数名tmp2は役割が読み取れない。",
      startLine: 420,
      lines: 0,
      startColumn: 5,
      width: 4
    }
  ]
})

export const sampleSarif = renderSarif(sampleRun)
