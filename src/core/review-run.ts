import { Result } from "effect"
import type { Fix } from "./fix.ts"
import { replyState, sortReplies, type FindingState, type Reply } from "./finding-response.ts"
import { baseName, isAbsolutePath, isSafeRelativePath } from "./paths.ts"
import { isHttpUri } from "./uri.ts"

export const RESULT_EXTENSION = ".reviewdesk.sarif"

export const RESULT_EXTENSIONS: ReadonlyArray<string> = [RESULT_EXTENSION, ".reviewdesk.json"]

export const FORMAT_VERSION = 3

export const resultFile = (historyFolder: string, runId: string): string => `${historyFolder}/${runId}${RESULT_EXTENSION}`

const resultExtension = (name: string): string | undefined =>
  RESULT_EXTENSIONS.find((extension) => name.length > extension.length && name.endsWith(extension))

export const isResultFile = (name: string): boolean => resultExtension(name) !== undefined

export const resultId = (path: string): string => {
  const name = baseName(path)
  const extension = resultExtension(name)

  return extension === undefined ? name : name.slice(0, -extension.length)
}

export type ReviewKind = "paths" | "diff"

export type Level = "error" | "warning" | "note"

export type DiffSide = "before" | "after"

export interface Region {
  readonly startLine: number
  readonly startColumn?: number
  readonly endLine?: number
  readonly endColumn?: number
}

export interface LineSpan {
  readonly startLine: number
  readonly endLine: number
}

export const lineSpan = (region: Region): LineSpan => {
  const end = region.endLine ?? region.startLine

  return { startLine: region.startLine, endLine: end > region.startLine && region.endColumn === 1 ? end - 1 : end }
}

export interface Target {
  readonly path: string
  readonly directory: boolean
}

export interface Tool {
  readonly name: string
  readonly version?: string
  readonly informationUri?: string
}

export interface Rule {
  readonly id: string
  readonly shortDescription?: string
  readonly fullDescription?: string
  readonly helpUri?: string
}

export const ruleLabel = (rule: Rule): string => rule.shortDescription ?? rule.id

export interface CriterionDocument {
  readonly ruleId: string
  readonly body: string
}

export interface Criteria {
  readonly folder: string
  readonly documents: ReadonlyArray<CriterionDocument>
  readonly unfinished: ReadonlyArray<string>
}

export interface Snapshot {
  readonly path: string
  readonly contents: string
}

export interface SingleDocument {
  readonly kind: "single"
  readonly current: Snapshot
}

export type ComparedDocument = { readonly kind: "compared"; readonly current: Snapshot } & (
  | { readonly status: "added"; readonly before: null }
  | { readonly status: "modified" | "renamed" | "copied"; readonly before: Snapshot }
)

export type ReviewedDocument = SingleDocument | ComparedDocument

export const beforeOf = (document: ReviewedDocument): Snapshot | null => (document.kind === "compared" ? document.before : null)

export interface Finding<D extends ReviewedDocument = ReviewedDocument> {
  readonly guid: string
  readonly ruleId?: string
  readonly level: Level
  readonly message: string
  readonly document: D
  readonly region: Region
  readonly fix?: Fix
  readonly replies: ReadonlyArray<Reply>
}

type Answered = Pick<Finding, "replies">

const stateChanges = (finding: Answered): ReadonlyArray<Reply> =>
  sortReplies(finding.replies).filter((reply) => replyState(reply) !== undefined)

export const stateOf = (finding: Answered): FindingState =>
  stateChanges(finding).reduce<FindingState>((state, reply) => replyState(reply) ?? state, "open")

export const notPlannedReason = (finding: Answered): string | undefined => {
  const last = stateChanges(finding).at(-1)

  return last?.action === "dismiss" ? last.reason : undefined
}

export const requiresAction = (finding: Finding): boolean => finding.level !== "note" && stateOf(finding) === "open"

export type DiffStatus = "added" | "deleted" | "modified" | "renamed" | "copied"

export type DiffPairOf<A> =
  | { readonly status: "added"; readonly before: null; readonly after: A }
  | { readonly status: "deleted"; readonly before: A; readonly after: null }
  | { readonly status: "modified" | "renamed" | "copied"; readonly before: A; readonly after: A }

export type DiffChange = DiffPairOf<string>

const changeKey = (change: DiffChange): string => `${change.after ?? change.before}\u0000${change.status}`

export const sortChanges = (changes: ReadonlyArray<DiffChange>): ReadonlyArray<DiffChange> =>
  changes.toSorted((left, right) => (changeKey(left) < changeKey(right) ? -1 : 1))

export const DIFF_STATUSES: ReadonlyArray<DiffStatus> = ["added", "deleted", "modified", "renamed", "copied"]

export const diffPair = <A>(status: DiffStatus, before: A | null, after: A | null): DiffPairOf<A> | undefined => {
  if (status === "added") return before === null && after !== null ? { status, before: null, after } : undefined

  if (status === "deleted") return before !== null && after === null ? { status, before, after: null } : undefined

  return before !== null && after !== null ? { status, before, after } : undefined
}

export interface Revision {
  readonly repositoryUri: string
  readonly revisionId: string
  readonly branch?: string
}

export type DiffState =
  | { readonly label?: string; readonly revision: Revision; readonly folder?: never }
  | { readonly label?: string; readonly folder: string; readonly revision?: never }

export interface DiffInfo {
  readonly before: DiffState
  readonly after: DiffState
  readonly changes: ReadonlyArray<DiffChange>
}

export const SOURCE_ROOT = "%SRCROOT%"

export const STATE_BASES = { before: "BEFORE", after: "AFTER" } as const

export const CRITERIA_BASE = "CRITERIA"

export const baseIdOf = (side: DiffSide | undefined): string => (side === undefined ? SOURCE_ROOT : STATE_BASES[side])

export const MANAGED_SUPPRESSION = { kind: "external", status: "accepted" } as const

export interface RunRecord<D extends ReviewedDocument> {
  readonly guid: string
  readonly tool: Tool
  readonly startTime: string
  readonly endTime: string
  readonly successful: boolean
  readonly rules: ReadonlyArray<Rule>
  readonly criteria?: Criteria
  readonly findings: ReadonlyArray<Finding<D>>
}

export type RunInput =
  | (RunRecord<SingleDocument> & {
      readonly kind: "paths"
      readonly targets: ReadonlyArray<Target>
      readonly files: ReadonlyArray<string>
    })
  | (RunRecord<ReviewedDocument> & { readonly kind: "diff"; readonly diff: DiffInfo })

declare const CHECKED: unique symbol

export type ReviewRun = RunInput & { readonly [CHECKED]: true }

export const replaceReplies = <R extends ReviewRun>(run: R, repliesAt: (at: number) => ReadonlyArray<Reply>): R => ({
  ...run,
  findings: run.findings.map((finding, at) => ({ ...finding, replies: repliesAt(at) }))
})

export const documentsOf = (run: RunInput): ReadonlyMap<string, ReviewedDocument> =>
  new Map(run.findings.map(({ document }) => [document.current.path, document]))

export type RunProblem =
  | { readonly kind: "EmptyRuleId"; readonly rule: number }
  | { readonly kind: "DuplicateRuleId"; readonly rule: number; readonly id: string }
  | { readonly kind: "CriterionRuleId"; readonly rule: number; readonly id: string }
  | { readonly kind: "EmptyCriteria" }
  | { readonly kind: "NotHttpUri"; readonly rule: number | undefined; readonly uri: string }
  | { readonly kind: "MissingRule"; readonly finding: number }
  | { readonly kind: "UnknownRule"; readonly finding: number; readonly id: string }
  | { readonly kind: "DuplicateGuid"; readonly finding: number }
  | { readonly kind: "DifferentDocument"; readonly finding: number }
  | { readonly kind: "UnlistedDocument"; readonly finding: number }
  | { readonly kind: "DifferentBefore"; readonly finding: number }
  | { readonly kind: "UnknownCriterion"; readonly where: "documents" | "unfinished"; readonly at: number; readonly id: string }

const isCriterionFile = (path: string): boolean => isSafeRelativePath(path) || isAbsolutePath(path)

const repeatedAt = (values: ReadonlyArray<string>): ReadonlyArray<number> => {
  const seen = new Set<string>()

  return values.flatMap((value, at) => {
    const known = seen.has(value)
    seen.add(value)

    return known ? [at] : []
  })
}

const ruleProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  const ids = run.rules.map((rule) => rule.id)
  const duplicated = new Set(repeatedAt(ids))

  return run.rules.flatMap((rule, at): ReadonlyArray<RunProblem> => {
    if (rule.id === "") return [{ kind: "EmptyRuleId", rule: at }]

    if (duplicated.has(at)) return [{ kind: "DuplicateRuleId", rule: at, id: rule.id }]

    if (run.criteria !== undefined && !isCriterionFile(rule.id)) return [{ kind: "CriterionRuleId", rule: at, id: rule.id }]

    return rule.helpUri === undefined || isHttpUri(rule.helpUri) ? [] : [{ kind: "NotHttpUri", rule: at, uri: rule.helpUri }]
  })
}

const toolProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  const uri = run.tool.informationUri

  return uri === undefined || isHttpUri(uri) ? [] : [{ kind: "NotHttpUri", rule: undefined, uri }]
}

const unknownRules = (
  run: RunInput,
  ids: ReadonlyArray<string>,
  problem: (id: string, at: number) => RunProblem
): ReadonlyArray<RunProblem> => {
  const known = new Set(run.rules.map((rule) => rule.id))

  return ids.flatMap((id, at) => (known.has(id) ? [] : [problem(id, at)]))
}

const findingRuleProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  const known = new Set(run.rules.map((rule) => rule.id))

  return run.findings.flatMap((finding, at): ReadonlyArray<RunProblem> => {
    if (finding.ruleId === undefined) {
      return run.rules.length > 0 ? [{ kind: "MissingRule", finding: at }] : []
    }

    return known.has(finding.ruleId) ? [] : [{ kind: "UnknownRule", finding: at, id: finding.ruleId }]
  })
}

const findingProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  const repeated = repeatedAt(run.findings.map((finding) => finding.guid)).map((at): RunProblem => ({ kind: "DuplicateGuid", finding: at }))

  return [...findingRuleProblems(run), ...repeated]
}

const sameContents = (left: Snapshot | null, right: Snapshot | null): boolean => left?.contents === right?.contents

const changeOf = (document: ReviewedDocument): string =>
  document.kind === "single" ? "" : JSON.stringify([document.status, document.before?.path ?? null, document.current.path])

const sameDocument = (left: ReviewedDocument, right: ReviewedDocument): boolean =>
  changeOf(left) === changeOf(right) && sameContents(left.current, right.current) && sameContents(beforeOf(left), beforeOf(right))

const isListed = (run: RunInput): ((document: ReviewedDocument) => boolean) => {
  if (run.kind === "paths") return () => true

  const changes = new Set(run.diff.changes.map(({ status, before, after }) => JSON.stringify([status, before, after])))
  const afters = new Set(run.diff.changes.map(({ after }) => after))

  return (document) => (document.kind === "single" ? !afters.has(document.current.path) : changes.has(changeOf(document)))
}

const documentProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  const listed = isListed(run)
  const documents = new Map<string, ReviewedDocument>()
  const befores = new Map<string, Snapshot>()

  return run.findings.flatMap(({ document }, at): ReadonlyArray<RunProblem> => {
    const known = documents.get(document.current.path)

    if (known !== undefined) return sameDocument(known, document) ? [] : [{ kind: "DifferentDocument", finding: at }]

    documents.set(document.current.path, document)

    if (!listed(document)) return [{ kind: "UnlistedDocument", finding: at }]

    const before = beforeOf(document)

    if (before === null) return []

    const shared = befores.get(before.path) ?? before
    befores.set(before.path, shared)

    return sameContents(shared, before) ? [] : [{ kind: "DifferentBefore", finding: at }]
  })
}

const criteriaProblems = (run: RunInput): ReadonlyArray<RunProblem> => {
  if (run.criteria === undefined) return []

  const empty: ReadonlyArray<RunProblem> = run.rules.length === 0 ? [{ kind: "EmptyCriteria" }] : []
  const documents = run.criteria.documents.map((document) => document.ruleId)

  return [
    ...empty,
    ...unknownRules(run, documents, (id, at) => ({ kind: "UnknownCriterion", where: "documents", at, id })),
    ...unknownRules(run, run.criteria.unfinished, (id, at) => ({ kind: "UnknownCriterion", where: "unfinished", at, id }))
  ]
}

export type RunProblems = ReadonlyArray<RunProblem>

const problemsOf = (run: RunInput): RunProblems => [
  ...toolProblems(run),
  ...ruleProblems(run),
  ...criteriaProblems(run),
  ...findingProblems(run),
  ...documentProblems(run)
]

const isReviewRun = (_run: RunInput, problems: RunProblems): _run is ReviewRun => problems.length === 0

export const reviewRun = (run: RunInput): Result.Result<ReviewRun, RunProblems> => {
  const problems = problemsOf(run)

  return isReviewRun(run, problems) ? Result.succeed(run) : Result.fail(problems)
}

export const runProblemMessage = (problem: RunProblem): string => {
  if (problem.kind === "EmptyRuleId") return "観点のidが空です"

  if (problem.kind === "DuplicateRuleId") return `前の観点と同じidです(${problem.id})`

  if (problem.kind === "CriterionRuleId") return `観点ファイルを指す相対パスか絶対パスではありません(${problem.id})`

  if (problem.kind === "EmptyCriteria") return "観点の無い実行に、観点フォルダの情報があります"

  if (problem.kind === "NotHttpUri") return `httpかhttpsのURIではありません(${problem.uri})`

  if (problem.kind === "MissingRule") return "観点のある実行ですが、指摘にruleIdがありません"

  if (problem.kind === "DuplicateGuid") return "前の指摘と同じです"

  if (problem.kind === "DifferentDocument") return "同じファイルへの前の指摘と、レビューした文書が違います"

  if (problem.kind === "UnlistedDocument") return "レビューした文書が、変更の一覧と違います"

  if (problem.kind === "DifferentBefore") return "変更前の同じファイルを持つ前の指摘と、変更前の中身が違います"

  return `tool.driver.rulesにありません(${problem.id})`
}

export const ruleOf = (run: ReviewRun, ruleId: string | undefined): Rule | undefined => run.rules.find((rule) => rule.id === ruleId)

export const criterionDocument = (run: ReviewRun, ruleId: string): CriterionDocument | undefined =>
  run.criteria?.documents.find((document) => document.ruleId === ruleId)

export interface Criterion {
  readonly rule: Rule
  readonly document: CriterionDocument
}

export const criteriaOf = (run: ReviewRun): ReadonlyArray<Criterion> =>
  run.rules.flatMap((rule) => {
    const document = criterionDocument(run, rule.id)

    return document === undefined ? [] : [{ rule, document }]
  })

export const criterionOf = (run: ReviewRun, ruleId: string | undefined): Criterion | undefined =>
  criteriaOf(run).find((criterion) => criterion.rule.id === ruleId)
