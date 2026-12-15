import {
  type DiffBaseline,
  type DiffState,
  type DiffStatus,
  type Level,
  type ReviewKind,
  type ReviewRun,
  type Target
} from "./review-run.ts"
import { filesWithFindings, subjectLabel, type FileFindings } from "./run-view.ts"

interface CriterionOverview {
  readonly id: string
  readonly title: string
  readonly findings: number
  readonly completed: boolean
}

export interface Duration {
  readonly hours: number
  readonly minutes: number
  readonly seconds: number
}

interface ReviewedFile {
  readonly path: string
  readonly status?: DiffStatus
  readonly from?: string
  readonly findings: number
  readonly file?: number
}

export type ScopeOverview =
  | { readonly kind: "paths"; readonly targets: ReadonlyArray<Target> }
  | {
      readonly kind: "diff"
      readonly before: DiffBaseline
      readonly after: DiffState
    }

export interface RunOverview {
  readonly kind: ReviewKind
  readonly subject: string
  readonly successful: boolean
  readonly tool: { readonly name: string; readonly version: string }
  readonly startTime: string
  readonly endTime: string
  readonly duration: Duration | undefined
  readonly findings: number
  readonly levels: Readonly<Record<Level, number>>
  readonly files: ReadonlyArray<FileFindings>
  readonly reviewed: ReadonlyArray<ReviewedFile>
  readonly unreviewed: ReadonlyArray<number>
  readonly criteria: ReadonlyArray<CriterionOverview>
  readonly scope: ScopeOverview
}

const SECONDS_PER_MINUTE = 60
const SECONDS_PER_HOUR = 3600
const MILLISECONDS_PER_SECOND = 1000

const durationOf = (startTime: string, endTime: string): Duration | undefined => {
  const elapsed = new Date(endTime).getTime() - new Date(startTime).getTime()

  if (!Number.isFinite(elapsed) || elapsed < 0) return undefined

  const total = Math.floor(elapsed / MILLISECONDS_PER_SECOND)

  return {
    hours: Math.floor(total / SECONDS_PER_HOUR),
    minutes: Math.floor((total % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE),
    seconds: total % SECONDS_PER_MINUTE
  }
}

const levelCounts = (run: ReviewRun): Readonly<Record<Level, number>> => ({
  error: run.findings.filter((finding) => finding.level === "error").length,
  warning: run.findings.filter((finding) => finding.level === "warning").length,
  note: run.findings.filter((finding) => finding.level === "note").length
})

const scopeOf = (run: ReviewRun): ScopeOverview =>
  run.kind === "paths" ? { kind: "paths", targets: run.targets } : { kind: "diff", before: run.diff.before, after: run.diff.after }

const withFindings = (path: string, files: ReadonlyArray<FileFindings>, matches: (file: FileFindings) => boolean) => {
  const at = files.findIndex((file) => file.path === path && matches(file))
  const found = files[at]

  return found === undefined ? { findings: 0 } : { findings: found.findings.length, file: at }
}

const reviewedFiles = (run: ReviewRun, files: ReadonlyArray<FileFindings>): ReadonlyArray<ReviewedFile> => {
  if (run.kind === "paths") {
    return run.files.map((path) => ({ path, ...withFindings(path, files, (file) => file.artifact !== undefined) }))
  }

  return run.diff.changes.map((change) => {
    const path = change.after ?? change.before
    const from = change.status === "renamed" || change.status === "copied" ? { from: change.before } : {}
    const found = change.after === null ? { findings: 0 } : withFindings(change.after, files, (file) => file.pair !== undefined)

    return { path, status: change.status, ...from, ...found }
  })
}

const summary = (run: ReviewRun) => ({
  kind: run.kind,
  subject: subjectLabel(run),
  successful: run.successful,
  tool: run.tool,
  startTime: run.startTime,
  endTime: run.endTime,
  duration: durationOf(run.startTime, run.endTime),
  findings: run.findings.length,
  levels: levelCounts(run),
  criteria: run.criteria.map((criterion) => ({
    id: criterion.id,
    title: criterion.shortDescription,
    findings: run.findings.filter((finding) => finding.criterionId === criterion.id).length,
    completed: criterion.completed
  })),
  scope: scopeOf(run)
})

export const runOverview = (run: ReviewRun): RunOverview => {
  const files = filesWithFindings(run)
  const reviewed = reviewedFiles(run, files)
  const listed = new Set(reviewed.map((file) => file.file))

  return {
    ...summary(run),
    files,
    reviewed,
    unreviewed: files.flatMap((_, at) => (listed.has(at) ? [] : [at]))
  }
}
