import { linesOutside } from "./line-range.ts"
import type { LineSpan } from "./review-run.ts"

const CONTEXT_LINES = 3

const MINIMUM_FOLDED_LINES = 3

export const foldedLines = (lineCount: number, shown: ReadonlyArray<LineSpan>): ReadonlyArray<LineSpan> => {
  const lines = shown
    .flatMap(({ startLine, endLine }) =>
      Array.from({ length: endLine - startLine + 1 + 2 * CONTEXT_LINES }, (_, at) => startLine - CONTEXT_LINES + at)
    )
    .toSorted((left, right) => left - right)

  return lines.length === 0
    ? []
    : linesOutside({ startLine: 1, endLine: lineCount }, lines).filter(
        ({ startLine, endLine }) => endLine - startLine + 1 >= MINIMUM_FOLDED_LINES
      )
}

export const unfoldedLines = (folds: ReadonlyArray<LineSpan>, visible: ReadonlyArray<LineSpan>): ReadonlyArray<LineSpan> =>
  folds.map(({ startLine, endLine }) => ({
    startLine: visible.some((range) => range.startLine <= startLine && startLine < range.endLine) ? startLine : startLine + 1,
    endLine
  }))

export const collapsedFolds = (
  lineCount: number,
  folds: ReadonlyArray<LineSpan>,
  visible: ReadonlyArray<LineSpan>
): ReadonlyArray<LineSpan> =>
  folds.filter(({ startLine, endLine }) => {
    const at = visible.findIndex((range) => range.endLine === startLine)
    const next = visible[at + 1]

    return at !== -1 && (next === undefined ? endLine === lineCount : next.startLine > endLine)
  })
