import { regionToRange } from "./position.ts"
import { ruleLabel, ruleOf, type DiffState, type Finding, type ReviewedDocument, type ReviewRun } from "./review-run.ts"
import { splitLines } from "./text.ts"

export interface FileFindings {
  readonly document: ReviewedDocument
  readonly findings: ReadonlyArray<Finding>
}

export const filesWithFindings = (run: ReviewRun): ReadonlyArray<FileFindings> => {
  const grouped = new Map<string, { readonly document: ReviewedDocument; readonly findings: Array<Finding> }>()

  for (const finding of run.findings) {
    const { document } = finding
    const group = grouped.get(document.current.path) ?? { document, findings: [] }
    grouped.set(document.current.path, group)
    group.findings.push(finding)
  }

  const files = [...grouped].toSorted(([left], [right]) => (left < right ? -1 : 1)).map(([, file]) => file)

  return [...files.filter(({ document }) => document.kind === "compared"), ...files.filter(({ document }) => document.kind === "single")]
}

export const originOf = (document: ReviewedDocument): string | undefined =>
  document.kind === "compared" && (document.status === "renamed" || document.status === "copied") ? document.before.path : undefined

export const fileDescription = ({ document, findings }: FileFindings): string => {
  const origin = originOf(document)

  return [String(findings.length), ...(origin === undefined ? [] : [`← ${origin}`])].join(" · ")
}

const pathLabel = (path: string): string => (path === "" ? "." : path)

const stateLabel = (state: DiffState): string => state.label ?? state.revision?.revisionId ?? pathLabel(state.folder ?? "")

export const subjectLabel = (run: ReviewRun): string =>
  run.kind === "diff"
    ? `${stateLabel(run.diff.before)} → ${stateLabel(run.diff.after)}`
    : run.targets.map((target) => pathLabel(target.path)).join(", ")

export const ruleLabelOf = (run: ReviewRun, ruleId: string): string => {
  const rule = ruleOf(run, ruleId)

  return rule === undefined ? ruleId : ruleLabel(rule)
}

export interface TextRange {
  readonly startLine: number
  readonly startCharacter: number
  readonly endLine: number
  readonly endCharacter: number
}

export interface PlacedFinding {
  readonly finding: Finding
  readonly rule: string | undefined
  readonly range: TextRange
}

export interface NumberedFinding {
  readonly placed: PlacedFinding
  readonly number: number
  readonly total: number
}

export const numberFindings = (all: ReadonlyArray<PlacedFinding>): ReadonlyArray<NumberedFinding> =>
  all
    .toSorted(({ range: left }, { range: right }) => left.startLine - right.startLine || left.startCharacter - right.startCharacter)
    .map((placed, at) => ({ placed, number: at + 1, total: all.length }))

export const findingsIn = (run: ReviewRun, { current }: ReviewedDocument): ReadonlyArray<Finding> =>
  run.findings.filter(({ document }) => document.current.path === current.path)

export const placeFindings = (run: ReviewRun, document: ReviewedDocument): ReadonlyArray<PlacedFinding> => {
  const lineLengths = splitLines(document.current.contents).map((line) => line.length)

  return findingsIn(run, document).map((finding) => {
    const range = regionToRange(finding.region)

    return {
      finding,
      rule: finding.ruleId === undefined ? undefined : ruleLabelOf(run, finding.ruleId),
      range: { ...range, endCharacter: range.endCharacter ?? lineLengths[range.endLine] ?? 0 }
    }
  })
}
