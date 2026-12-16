import type { DiffRow } from "./diff-rows.ts"

const CONTEXT_LINES = 3

export const EXPAND_LINES = 20

export interface Reveal {
  readonly top: number
  readonly bottom: number
}

export type ExpandDirection = "up" | "down" | "all"

export type HunkItem =
  | { readonly kind: "row"; readonly row: DiffRow; readonly at: number }
  | {
      readonly kind: "gap"
      readonly gap: number
      readonly hidden: number
      readonly up: boolean
      readonly down: boolean
      readonly header: string | undefined
    }

interface Span {
  readonly start: number
  readonly end: number
}

const keptSpans = (count: number, kept: ReadonlySet<number>): ReadonlyArray<Span> => {
  const spans: Array<Span> = []

  for (const at of [...kept].toSorted((left, right) => left - right)) {
    const start = Math.max(0, at - CONTEXT_LINES)
    const end = Math.min(count, at + CONTEXT_LINES + 1)
    const last = spans.at(-1)

    if (last !== undefined && start <= last.end) {
      spans[spans.length - 1] = { start: last.start, end: Math.max(last.end, end) }
    } else {
      spans.push({ start, end })
    }
  }

  return spans
}

const NONE: Reveal = { top: 0, bottom: 0 }

const rangeLabel = (lines: ReadonlyArray<number | null>): string => {
  const numbers = lines.filter((line) => line !== null)
  const first = numbers[0]

  return `${first === undefined ? 0 : first + 1},${numbers.length}`
}

export const hunkHeader = (rows: ReadonlyArray<DiffRow>): string =>
  `@@ -${rangeLabel(rows.map((row) => row.before))} +${rangeLabel(rows.map((row) => row.after))} @@`

const rowItems = (rows: ReadonlyArray<DiffRow>, start: number, end: number): ReadonlyArray<HunkItem> =>
  rows.slice(start, end).map((row, offset) => ({ kind: "row", row, at: start + offset }))

const visibleUntil = (items: ReadonlyArray<HunkItem>, from: number): ReadonlyArray<DiffRow> => {
  const rows: Array<DiffRow> = []

  for (const item of items.slice(from)) {
    if (item.kind === "gap") break

    rows.push(item.row)
  }

  return rows
}

const withHeaders = (items: ReadonlyArray<HunkItem>): ReadonlyArray<HunkItem> =>
  items.map((item, at) => (item.kind === "gap" && item.up ? { ...item, header: hunkHeader(visibleUntil(items, at + 1)) } : item))

export const hunkItems = (
  rows: ReadonlyArray<DiffRow>,
  kept: ReadonlySet<number>,
  revealOf: (gap: number) => Reveal = () => NONE
): ReadonlyArray<HunkItem> => {
  const spans = keptSpans(rows.length, kept)
  const bounds = [{ start: 0, end: 0 }, ...spans, { start: rows.length, end: rows.length }]
  const items: Array<HunkItem> = []

  for (const [gap, span] of spans.entries()) {
    const previous = bounds[gap]?.end ?? 0
    const reveal = revealOf(gap)
    const shownTop = Math.min(span.start, previous + (gap === 0 ? 0 : reveal.top))
    const shownBottom = Math.max(shownTop, span.start - reveal.bottom)

    items.push(...rowItems(rows, previous, shownTop))

    if (gap === 0 || shownBottom > shownTop) {
      items.push({ kind: "gap", gap, hidden: shownBottom - shownTop, up: true, down: gap > 0, header: undefined })
    }

    items.push(...rowItems(rows, shownBottom, span.end))
  }

  const lastEnd = spans.at(-1)?.end ?? 0
  const trailing = spans.length
  const shown = Math.min(rows.length, lastEnd + revealOf(trailing).top)

  items.push(...rowItems(rows, lastEnd, shown))

  if (shown < rows.length) {
    items.push({ kind: "gap", gap: trailing, hidden: rows.length - shown, up: false, down: true, header: undefined })
  }

  return withHeaders(items)
}

export const expand = (reveal: Reveal, direction: ExpandDirection, hidden: number): Reveal =>
  ({
    up: { ...reveal, bottom: reveal.bottom + EXPAND_LINES },
    down: { ...reveal, top: reveal.top + EXPAND_LINES },
    all: { top: reveal.top + hidden, bottom: reveal.bottom + hidden }
  })[direction]
