import { lineSpan, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, pairView, placeFindings, type FileFindings, type PlacedFinding } from "../../../core/run-view.ts"
import { splitLines } from "../../../core/text.ts"
import { diffRows, type DiffRow } from "./diff-rows.ts"

export const linesOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<string> =>
  artifact === null ? [] : splitLines(artifactContents(run, artifact))

export const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

export const lastLine = (item: PlacedFinding): number => lineSpan(item.finding.region).endLine - 1

export const endingOn = (placed: ReadonlyArray<PlacedFinding>, line: number): ReadonlyArray<PlacedFinding> =>
  placed.filter((item) => !item.outOfRange && lastLine(item) === line)

export const flaggedLines = (placed: ReadonlyArray<PlacedFinding>): ReadonlySet<number> =>
  new Set(
    placed.flatMap((item) =>
      item.outOfRange ? [] : Array.from({ length: lastLine(item) - item.range.startLine + 1 }, (_, at) => item.range.startLine + at)
    )
  )

export const lineNumber = (line: number | null): string => (line === null ? "" : String(line + 1))

export interface FileCode {
  readonly name: string
  readonly paired: boolean
  readonly before: number | null
  readonly after: number | null
  readonly rows: ReadonlyArray<DiffRow>
  readonly placed: ReadonlyArray<PlacedFinding>
}

const contextRows = (lines: ReadonlyArray<string>): ReadonlyArray<DiffRow> =>
  lines.map((text, line) => ({ kind: "context", before: line, after: line, text }))

export const fileCode = (run: ReviewRun, file: FileFindings): FileCode => {
  const name = file.path.slice(file.path.lastIndexOf("/") + 1)
  const pair = file.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]

  if (pair === undefined) {
    const artifact = file.artifact ?? null

    return {
      name,
      paired: false,
      before: null,
      after: artifact,
      rows: contextRows(linesOf(run, artifact)),
      placed: placedOf(run, artifact)
    }
  }

  const view = pairView(run, pair)

  return {
    name,
    paired: true,
    before: view.before.artifact,
    after: view.after.artifact,
    rows: diffRows(linesOf(run, view.before.artifact), linesOf(run, view.after.artifact)),
    placed: placedOf(run, view.after.artifact)
  }
}

export const changedRows = (code: FileCode): ReadonlySet<number> => {
  const flagged = flaggedLines(code.placed)

  return new Set(code.rows.flatMap((row, at) => (row.kind !== "context" || (row.after !== null && flagged.has(row.after)) ? [at] : [])))
}

interface DiffStat {
  readonly added: number
  readonly removed: number
}

export const diffStat = (rows: ReadonlyArray<DiffRow>): DiffStat => ({
  added: rows.filter((row) => row.kind === "added").length,
  removed: rows.filter((row) => row.kind === "removed").length
})
