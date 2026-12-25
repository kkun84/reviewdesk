import { Result } from "effect"
import * as fc from "fast-check"
import { actionOfState, createReply, type FindingState, type Reply, type ReplyInput } from "../../core/finding-response.ts"
import type { Fix } from "../../core/fix.ts"
import { isWithin } from "../../core/paths.ts"
import { beforeOf, replaceReplies, reviewRun, sortChanges, type RunInput } from "../../core/review-run.ts"
import { uuidFromBytes } from "../../core/uuid.ts"
import { renderSarif } from "../../core/write-run.ts"
import type {
  Criteria,
  DiffChange,
  DiffInfo,
  DiffSide,
  DiffStatus,
  Finding,
  Region,
  ReviewedDocument,
  ReviewKind,
  ReviewRun,
  Rule,
  SingleDocument,
  Snapshot
} from "../../core/review-run.ts"

export type RawStatus = DiffStatus | "unchanged"

export interface RawRun {
  readonly kind: ReviewKind
  readonly successful: boolean
  readonly withCriteria?: boolean
  readonly criteria: ReadonlyArray<string>
  readonly files: ReadonlyArray<string>
  readonly statuses?: ReadonlyArray<RawStatus>
  readonly listed?: ReadonlyArray<RawListed>
  readonly beforeFolder?: boolean
  readonly afterRevision?: boolean
  readonly folder?: string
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

const numberedUuid = (tag: number, first: number, second: number): string =>
  uuidFromBytes([
    tag,
    (first >> 8) & 0xff,
    first & 0xff,
    (second >> 8) & 0xff,
    second & 0xff,
    ...Array.from({ length: 11 }, (_, byte) => byte + 5)
  ])

export const findingGuid = (at: number): string => numberedUuid(0xf0, at, 0)

export const replyIdOf = (finding: number, reply: number): string => numberedUuid(0xee, finding, reply)

export const RUN_GUID = "5f0c6f1e-8d2b-4c3a-9e7d-1a2b3c4d5e6f"

export const checkedRun = (input: RunInput): ReviewRun => Result.getOrThrow(reviewRun(input))

export const replyFrom = (input: ReplyInput): Reply => Result.getOrThrow(createReply(input))

const replyOf = (raw: RawReply, finding: number, at: number): Reply =>
  replyFrom({
    id: replyIdOf(finding, at),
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
  withCriteria: fc.boolean(),
  criteria: fc.uniqueArray(fc.constantFrom("naming.md", "security/input.md", "perf.md", "a-b_c.md"), { minLength: 0, maxLength: 3 }),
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
  beforeFolder: fc.boolean(),
  afterRevision: fc.boolean(),
  findings: fc.array(
    fc.record(
      {
        criterion: fc.nat(10),
        file: fc.nat(10),
        level: fc.constantFrom("error", "warning", "note"),
        message: fc.constantFrom(...MESSAGES),
        startLine: fc.integer({ min: 1, max: 50 }),
        lines: fc.nat(2),
        startColumn: fc.option(fc.integer({ min: 1, max: 20 }), { nil: undefined }),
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

const SNAPSHOT_LINES = 60

const LINE_WIDTH = 40

export const contentsOf = (path: string): string =>
  [`// ${path}`, ...Array.from({ length: SNAPSHOT_LINES - 1 }, (_, at) => `line ${at + 2}`), ""]
    .map((line) => (line === "" ? line : line.padEnd(LINE_WIDTH, " ")))
    .join("\n")

const changeOf = (status: DiffStatus, path: string): DiffChange => {
  if (status === "added") return { status, before: null, after: path }

  if (status === "deleted") return { status, before: path, after: null }

  return { status, before: status === "modified" ? path : `old/${path}`, after: path }
}

const statusOf = (raw: RawRun, at: number): RawStatus => raw.statuses?.[at] ?? "added"

const singleOf = (current: Snapshot): SingleDocument => ({ kind: "single", current })

const snapshotIn = (side: "before" | "after", path: string): Snapshot => ({ path, contents: contentsOf(`${side}/${path}`) })

const documentOf = (path: string, status: RawStatus): ReadonlyArray<ReviewedDocument> => {
  if (status === "deleted") return []

  const current = snapshotIn("after", path)

  if (status === "unchanged") return [singleOf(current)]

  if (status === "added") return [{ kind: "compared", status, before: null, current }]

  return [{ kind: "compared", status, before: snapshotIn("before", status === "modified" ? path : `old/${path}`), current }]
}

const changesOf = (raw: RawRun): ReadonlyArray<DiffChange> => {
  const reviewed = raw.files.flatMap((path, at): ReadonlyArray<DiffChange> => {
    const status = statusOf(raw, at)

    return status === "unchanged" ? [] : [changeOf(status, path)]
  })

  return sortChanges([...reviewed, ...(raw.listed ?? []).map((item) => changeOf(item.status, item.path))])
}

const REPOSITORY = "https://github.com/example/app.git"

const BEFORE = {
  label: "v1.0",
  revision: { repositoryUri: REPOSITORY, revisionId: "1111111111111111111111111111111111111111" }
}

const states = (beforeFolder: boolean, afterRevision: boolean, folder: string): Omit<DiffInfo, "changes"> => {
  const before = beforeFolder ? { folder: "before", label: "変更前" } : BEFORE

  return afterRevision
    ? {
        before,
        after: {
          label: "main",
          revision: { repositoryUri: REPOSITORY, revisionId: "2222222222222222222222222222222222222222", branch: "main" }
        }
      }
    : { before, after: { folder, label: "作業ツリー" } }
}

const FENCE = "`".repeat(4)

const ruleOf = (id: string, withCriteria: boolean): Rule =>
  withCriteria || id === "naming" || id === "naming.md"
    ? {
        id,
        shortDescription: `観点 ${id}`,
        fullDescription: `${id}の観点で問題を探す。{0}のような波括弧も文字のまま書く。`,
        ...(id === "naming" || id === "naming.md" ? { helpUri: "https://example.com/rules/naming" } : {})
      }
    : { id }

const bodyOf = (id: string): string =>
  id === "naming" || id === "naming.md" ? `# 観点 naming\n\n${FENCE}c\nif (a) { b }\n${FENCE}\n` : `# 観点 ${id}\n\n本文\n`

const criteriaOf = (raw: RawRun): { readonly criteria?: Criteria } =>
  raw.withCriteria === false || raw.criteria.length === 0
    ? {}
    : {
        criteria: {
          folder: "review-criteria",
          documents: raw.criteria.map((id) => ({ ruleId: id, body: bodyOf(id) })),
          unfinished: raw.successful ? [] : raw.criteria.slice(0, 1)
        }
      }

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

const findingsOf = <D extends ReviewedDocument>(raw: RawRun, documents: ReadonlyArray<D>): ReadonlyArray<Finding<D>> =>
  raw.findings.flatMap((finding, at) => {
    const document = documents[finding.file % documents.length]
    const ruleId = raw.criteria[finding.criterion % raw.criteria.length]

    return document === undefined
      ? []
      : [
          {
            guid: findingGuid(at),
            ...(ruleId === undefined ? {} : { ruleId }),
            level: finding.level,
            message: finding.message,
            document,
            region: region(finding),
            ...(finding.fix === undefined ? {} : { fix: fixOf(finding.fix) }),
            replies: (finding.replies ?? []).map((reply, index) => replyOf(reply, at, index))
          }
        ]
  })

export const toRun = (raw: RawRun): ReviewRun => {
  const record = {
    guid: RUN_GUID,
    tool: { name: "reviewdesk", version: "0.1.0" },
    startTime: "2026-12-11T08:13:00.000Z",
    endTime: "2026-12-11T08:21:40.000Z",
    successful: raw.criteria.length > 0 ? raw.successful : true,
    rules: raw.criteria.map((id) => ruleOf(id, raw.withCriteria !== false)),
    ...criteriaOf(raw)
  }

  if (raw.kind === "paths") {
    const documents = raw.files.map((path) => singleOf({ path, contents: contentsOf(path) }))

    return checkedRun(pathsRun({ ...record, findings: findingsOf(raw, documents) }, raw))
  }

  const documents = raw.files.flatMap((path, at) => documentOf(path, statusOf(raw, at)))

  return checkedRun({
    ...record,
    kind: "diff",
    findings: findingsOf(raw, documents),
    diff: { ...states(raw.beforeFolder === true, raw.afterRevision === true, raw.folder ?? ""), changes: changesOf(raw) }
  })
}

export const withReplies = (run: ReviewRun, replies: ReadonlyArray<Reply>): ReviewRun => replaceReplies(run, () => replies)

export const mapFindings = (run: ReviewRun, change: <F extends Finding>(finding: F) => F): ReviewRun =>
  checkedRun(
    run.kind === "paths"
      ? { ...run, findings: run.findings.map((finding) => change(finding)) }
      : { ...run, findings: run.findings.map((finding) => change(finding)) }
  )

type ContentsFor = (snapshot: Snapshot, side: DiffSide) => string

const withDocumentContents = <D extends ReviewedDocument>(document: D, contentsFor: ContentsFor): D => {
  const current = { ...document.current, contents: contentsFor(document.current, "after") }
  const before = beforeOf(document)

  return before === null
    ? { ...document, current }
    : { ...document, current, before: { ...before, contents: contentsFor(before, "before") } }
}

export const withContents = (run: ReviewRun, contentsFor: ContentsFor): ReviewRun =>
  mapFindings(run, (finding) => ({ ...finding, document: withDocumentContents(finding.document, contentsFor) }))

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
      startLine: 42,
      lines: 0,
      startColumn: 5,
      width: 4
    }
  ]
})

export const sampleSarif = renderSarif(sampleRun)
