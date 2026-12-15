import type { LineSpan } from "./review-run.ts"

export const lineRanges = (lines: ReadonlyArray<number>): ReadonlyArray<LineSpan> => {
  const ranges: Array<LineSpan> = []

  for (const line of lines) {
    const last = ranges.at(-1)

    if (last !== undefined && last.endLine + 1 === line) {
      ranges[ranges.length - 1] = { startLine: last.startLine, endLine: line }
    } else {
      ranges.push({ startLine: line, endLine: line })
    }
  }

  return ranges
}

export const linesOutside = (range: LineSpan, lines: ReadonlyArray<number>): ReadonlyArray<LineSpan> => {
  const gaps: Array<LineSpan> = []
  let next = range.startLine

  for (const line of lines) {
    if (line < next) continue

    if (line > range.endLine) break

    if (line > next) gaps.push({ startLine: next, endLine: line - 1 })

    next = line + 1
  }

  return next > range.endLine ? gaps : [...gaps, { startLine: next, endLine: range.endLine }]
}

export const describeRanges = (ranges: ReadonlyArray<LineSpan>): string =>
  ranges.map(({ startLine, endLine }) => (startLine === endLine ? `${startLine}` : `${startLine}〜${endLine}`)).join("、")

export const describeLines = (lines: ReadonlyArray<number>): string => describeRanges(lineRanges(lines))
