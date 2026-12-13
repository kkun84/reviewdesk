import { fitRange, regionToRange } from "./position.ts"
import { isResultFile, pairWithAfter, type DiffPair, type DiffState, type DiffStatus, type Finding, type ReviewRun } from "./review-run.ts"
import { splitLines } from "./text.ts"

export interface FileFindings {
  readonly path: string
  readonly artifact?: number
  readonly pair?: number
  readonly from?: string
  readonly status?: DiffStatus
  readonly findings: ReadonlyArray<Finding>
}

const findingsByArtifact = (run: ReviewRun): ReadonlyMap<number, ReadonlyArray<Finding>> => {
  const grouped = new Map<number, Array<Finding>>()

  for (const finding of run.findings) {
    grouped.set(finding.artifactIndex, [...(grouped.get(finding.artifactIndex) ?? []), finding])
  }

  return grouped
}

const diffFiles = (
  run: Extract<ReviewRun, { kind: "diff" }>,
  grouped: ReadonlyMap<number, ReadonlyArray<Finding>>
): ReadonlyArray<FileFindings> => {
  const byPair = new Map<number, Array<Finding>>()
  const unpaired: Array<FileFindings> = []

  for (const [at, findings] of grouped) {
    const owner = pairWithAfter(run.diff.pairs, at)

    if (owner === undefined) {
      unpaired.push({
        path: run.artifacts[at]?.path ?? "",
        artifact: at,
        findings
      })
    } else {
      byPair.set(owner, [...(byPair.get(owner) ?? []), ...findings])
    }
  }

  const paired = run.diff.pairs.flatMap((pair, at): ReadonlyArray<FileFindings> => {
    const findings = byPair.get(at) ?? []
    const from = pair.status === "renamed" || pair.status === "copied" ? pathOf(run, pair.before) : undefined

    return findings.length === 0
      ? []
      : [{ path: pairView(run, pair).path, pair: at, status: pair.status, ...(from === undefined ? {} : { from }), findings }]
  })

  return [...paired, ...unpaired]
}

export const filesWithFindings = (run: ReviewRun): ReadonlyArray<FileFindings> => {
  const grouped = findingsByArtifact(run)

  if (run.kind === "diff") {
    return diffFiles(run, grouped)
  }

  return run.artifacts.flatMap((artifact, at) => {
    const findings = grouped.get(at) ?? []

    return findings.length === 0 ? [] : [{ path: artifact.path, artifact: at, findings }]
  })
}

export const fileDescription = (file: FileFindings): string =>
  [String(file.findings.length), ...(file.from === undefined ? [] : [`← ${file.from}`])].join(" · ")

const pathLabel = (path: string): string => (path === "" ? "." : path)

const stateLabel = (state: DiffState): string => state.label ?? state.revision?.revisionId ?? pathLabel(state.workingTree ?? "")

export const subjectLabel = (run: ReviewRun): string =>
  run.kind === "diff"
    ? `${stateLabel(run.diff.before)} → ${stateLabel(run.diff.after)}`
    : run.targets.map((target) => pathLabel(target.path)).join(", ")

const pathOf = (run: ReviewRun, at: number | null): string | undefined => (at === null ? undefined : run.artifacts[at]?.path)

export const artifactContents = (run: ReviewRun, at: number | null): string => (at === null ? "" : (run.artifacts[at]?.contents ?? ""))

interface PairSide {
  readonly artifact: number | null
  readonly path: string
}

interface PairView {
  readonly path: string
  readonly before: PairSide
  readonly after: PairSide
}

export const pairView = (run: ReviewRun, pair: DiffPair): PairView => {
  const beforePath = pathOf(run, pair.before)
  const afterPath = pathOf(run, pair.after)
  const path = afterPath ?? beforePath ?? ""

  return {
    path,
    before: { artifact: pair.before, path: beforePath ?? path },
    after: { artifact: pair.after, path: afterPath ?? path }
  }
}

export const criterionLabel = (run: ReviewRun, criterionId: string): string =>
  run.criteria.find((criterion) => criterion.id === criterionId)?.shortDescription ?? criterionId

export interface TextRange {
  readonly startLine: number
  readonly startCharacter: number
  readonly endLine: number
  readonly endCharacter: number
}

export interface PlacedFinding {
  readonly finding: Finding
  readonly criterion: string
  readonly range: TextRange
  readonly outOfRange: boolean
}

export const placeFindings = (run: ReviewRun, artifact: number): ReadonlyArray<PlacedFinding> => {
  const lineLengths = splitLines(artifactContents(run, artifact)).map((line) => line.length)

  return run.findings.flatMap((finding) => {
    if (finding.artifactIndex !== artifact) return []

    const { range, outOfRange } = fitRange(regionToRange(finding.region), lineLengths)

    return [
      {
        finding,
        criterion: criterionLabel(run, finding.criterionId),
        range: {
          ...range,
          endCharacter: range.endCharacter ?? lineLengths[range.endLine] ?? 0
        },
        outOfRange
      }
    ]
  })
}

const pad = (value: number): string => String(value).padStart(2, "0")

export const localTimeLabel = (time: Date): string =>
  `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())} ${pad(time.getHours())}:${pad(time.getMinutes())}`

export const affectsRunList = (pathInHistory: string): boolean =>
  pathInHistory === "" || (!pathInHistory.includes("/") && isResultFile(pathInHistory))
