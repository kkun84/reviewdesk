import { foldedLines } from "../../../core/folding.ts"
import { lineSpan, type ReviewRun } from "../../../core/review-run.ts"
import {
  artifactContents,
  filesWithFindings,
  pairView,
  placeFindings,
  type FileFindings,
  type PlacedFinding,
  type TextRange
} from "../../../core/run-view.ts"
import { splitLines } from "../../../core/text.ts"
import { diffRows, type DiffRow } from "./diff-rows.ts"
import { lineSegments, type Segment } from "./text-marks.ts"

export type CodeRow = DiffRow | { readonly kind: "plain"; readonly before: null; readonly after: number; readonly text: string }

interface FlaggedLine {
  readonly segments: ReadonlyArray<Segment>
  readonly ending: ReadonlyArray<PlacedFinding>
}

export interface CodeBlock {
  readonly rows: ReadonlyArray<CodeRow>
  readonly foldable: boolean
}

export interface FileLayout {
  readonly file: FileFindings
  readonly comparison: "none" | "shown" | "skipped"
  readonly blocks: ReadonlyArray<CodeBlock>
  readonly flagged: ReadonlyMap<number, FlaggedLine>
}

const linesOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<string> =>
  artifact === null ? [] : splitLines(artifactContents(run, artifact))

const flaggedLines = (run: ReviewRun, artifact: number | null, lines: ReadonlyArray<string>): ReadonlyMap<number, FlaggedLine> => {
  const covered = new Map<number, { readonly ranges: Array<TextRange>; readonly ending: Array<PlacedFinding> }>()

  for (const item of artifact === null ? [] : placeFindings(run, artifact)) {
    const last = lineSpan(item.finding.region).endLine - 1

    for (let line = item.range.startLine; line <= last; line += 1) {
      const known = covered.get(line) ?? { ranges: [], ending: [] }

      covered.set(line, known)
      known.ranges.push(item.range)

      if (line === last) known.ending.push(item)
    }
  }

  return new Map(
    Array.from(covered, ([line, { ranges, ending }]) => [line, { segments: lineSegments(lines[line] ?? "", line, ranges), ending }])
  )
}

const blocksOf = (rows: ReadonlyArray<CodeRow>, flagged: ReadonlyMap<number, FlaggedLine>): ReadonlyArray<CodeBlock> => {
  const shown = rows.flatMap((row, at) =>
    row.kind === "added" || row.kind === "removed" || flagged.has(row.after) ? [{ startLine: at + 1, endLine: at + 1 }] : []
  )

  const blocks: Array<CodeBlock> = []
  let next = 0

  for (const { startLine, endLine } of foldedLines(rows.length, shown)) {
    if (startLine - 1 > next) blocks.push({ rows: rows.slice(next, startLine - 1), foldable: false })

    blocks.push({ rows: rows.slice(startLine - 1, endLine), foldable: true })
    next = endLine
  }

  return next < rows.length ? [...blocks, { rows: rows.slice(next), foldable: false }] : blocks
}

const layOut = (run: ReviewRun, file: FileFindings): FileLayout => {
  const pair = file.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]
  const sides = pair === undefined ? undefined : pairView(run, pair)
  const artifact = sides === undefined ? (file.artifact ?? null) : sides.after.artifact
  const lines = linesOf(run, artifact)
  const compared = sides === undefined ? undefined : diffRows(linesOf(run, sides.before.artifact), lines)

  const rows = compared ?? lines.map((text, after) => ({ kind: "plain", before: null, after, text }) as const)
  const flagged = flaggedLines(run, artifact, lines)

  return {
    file,
    comparison: sides === undefined ? "none" : compared === undefined ? "skipped" : "shown",
    blocks: blocksOf(rows, flagged),
    flagged
  }
}

const layouts = new WeakMap<ReviewRun, Map<number, FileLayout>>()

export const layoutOf = (run: ReviewRun, selected: number): FileLayout | undefined => {
  const known = layouts.get(run) ?? new Map<number, FileLayout>()
  const cached = known.get(selected)

  if (cached !== undefined) return cached

  const file = filesWithFindings(run)[selected]

  if (file === undefined) return undefined

  const layout = layOut(run, file)
  layouts.set(run, known.set(selected, layout))

  return layout
}
