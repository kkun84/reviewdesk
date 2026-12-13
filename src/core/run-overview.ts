import {
  DIFF_STATUSES,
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

export type ScopeOverview =
  | { readonly kind: "paths"; readonly targets: ReadonlyArray<Target> }
  | {
      readonly kind: "diff"
      readonly before: DiffBaseline
      readonly after: DiffState
      readonly changes: ReadonlyArray<{ readonly status: DiffStatus; readonly files: number }>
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
  run.kind === "paths"
    ? { kind: "paths", targets: run.targets }
    : {
        kind: "diff",
        before: run.diff.before,
        after: run.diff.after,
        changes: DIFF_STATUSES.flatMap((status) => {
          const files = run.diff.pairs.filter((pair) => pair.status === status).length

          return files === 0 ? [] : [{ status, files }]
        })
      }

export const runOverview = (run: ReviewRun): RunOverview => ({
  kind: run.kind,
  subject: subjectLabel(run),
  successful: run.successful,
  tool: run.tool,
  startTime: run.startTime,
  endTime: run.endTime,
  duration: durationOf(run.startTime, run.endTime),
  findings: run.findings.length,
  levels: levelCounts(run),
  files: filesWithFindings(run),
  criteria: run.criteria.map((criterion) => ({
    id: criterion.id,
    title: criterion.shortDescription,
    findings: run.findings.filter((finding) => finding.criterionId === criterion.id).length,
    completed: criterion.completed
  })),
  scope: scopeOf(run)
})
