import { createAnchor, type Anchor, type LineAnchor } from "./anchor.ts"
import type { LineSpan, Region } from "./review-run.ts"
import { splitLines } from "./text.ts"

export interface Fix {
  readonly description: string
  readonly lines: ReadonlyArray<string>
}

interface Replacement {
  readonly deletedRegion: Region
  readonly insertedContent: string
}

interface Offsets {
  readonly start: number
  readonly end: number
}

interface TextLine {
  readonly start: number
  readonly end: number
}

const LINE_BREAK = /\r\n|\r|\n/gu

const linesOf = (text: string): ReadonlyArray<TextLine> => {
  const lines: Array<TextLine> = []
  let start = 0

  for (const match of text.matchAll(LINE_BREAK)) {
    lines.push({ start, end: match.index })
    start = match.index + match[0].length
  }

  lines.push({ start, end: text.length })

  return lines
}

const lineBreakOf = (text: string): string => text.match(/\r\n|\r|\n/u)?.[0] ?? "\n"

export const hasLineBreak = (line: string): boolean => /[\r\n]/u.test(line)

const columnAt = (line: TextLine, column: number): number | undefined =>
  column - 1 <= line.end - line.start ? line.start + column - 1 : undefined

export const offsetsOf = (text: string, region: Region): Offsets | undefined => {
  const lines = linesOf(text)
  const first = lines[region.startLine - 1]
  const last = lines[(region.endLine ?? region.startLine) - 1]

  if (first === undefined || last === undefined) return undefined

  const start = columnAt(first, region.startColumn ?? 1)
  const end = region.endColumn === undefined ? last.end : columnAt(last, region.endColumn)

  return start === undefined || end === undefined || end < start ? undefined : { start, end }
}

export const applyReplacement = (text: string, replacement: Replacement): string | undefined => {
  const offsets = offsetsOf(text, replacement.deletedRegion)

  return offsets === undefined ? undefined : text.slice(0, offsets.start) + replacement.insertedContent + text.slice(offsets.end)
}

const wholeLines = ({ startLine, endLine }: LineSpan): Region => (endLine === startLine ? { startLine } : { startLine, endLine })

const deletion = (text: string, span: LineSpan): Region => {
  const { startLine, endLine } = span
  const lines = linesOf(text)

  if (endLine < lines.length) return { startLine, startColumn: 1, endLine: endLine + 1, endColumn: 1 }

  const previous = lines[startLine - 2]
  const last = lines[endLine - 1]

  return previous === undefined || last === undefined
    ? wholeLines(span)
    : {
        startLine: startLine - 1,
        startColumn: previous.end - previous.start + 1,
        endLine,
        endColumn: last.end - last.start + 1
      }
}

export const replaceLines = (text: string, span: LineSpan, lines: ReadonlyArray<string>): Replacement =>
  lines.length === 0
    ? { deletedRegion: deletion(text, span), insertedContent: "" }
    : { deletedRegion: wholeLines(span), insertedContent: lines.join(lineBreakOf(text)) }

const sameRegion = (left: Region, right: Region): boolean =>
  left.startLine === right.startLine &&
  left.startColumn === right.startColumn &&
  left.endLine === right.endLine &&
  left.endColumn === right.endColumn

export const linesOfReplacement = (text: string, span: LineSpan, replacement: Replacement): ReadonlyArray<string> | undefined => {
  const empty = replaceLines(text, span, [])
  const lines = sameRegion(replacement.deletedRegion, empty.deletedRegion) && replacement.insertedContent === "" ? [] : null
  const read = lines ?? replacement.insertedContent.split(lineBreakOf(text))
  const written = replaceLines(text, span, read)

  return !read.some((line) => hasLineBreak(line)) && sameRegion(written.deletedRegion, replacement.deletedRegion) ? read : undefined
}

export const fixDiff = (snapshot: string, span: LineSpan, fix: Fix): ReadonlyArray<string> => [
  ...splitLines(snapshot)
    .slice(span.startLine - 1, span.endLine)
    .map((line) => `-${line}`),
  ...fix.lines.map((line) => `+${line}`)
]

const sameLines = (left: ReadonlyArray<string>, right: ReadonlyArray<string>): boolean =>
  left.length === right.length && left.every((line, index) => line === right[index])

const holdsFixAroundSpan = (current: ReadonlyArray<string>, span: LineSpan, lines: ReadonlyArray<string>): boolean => {
  for (let first = Math.max(1, span.endLine - lines.length + 1); first <= span.startLine; first += 1) {
    if (sameLines(current.slice(first - 1, first - 1 + lines.length), lines)) return true
  }

  return false
}

export const fixAnchorWith = (matcher: LineAnchor, span: LineSpan, fix?: Fix): Anchor => {
  const anchor = matcher.anchor(span.startLine, span.endLine)

  if (fix === undefined || anchor.kind !== "current") return anchor

  const current = matcher.currentLines()

  if (current === undefined) return anchor

  const original = matcher.snapshotLines().slice(span.startLine - 1, span.endLine)

  return sameLines(fix.lines, original) || !holdsFixAroundSpan(current, anchor, fix.lines) ? anchor : { kind: "outdated" }
}

export const fixAnchor = (snapshot: string, current: string | undefined, span: LineSpan, fix?: Fix): Anchor =>
  fixAnchorWith(createAnchor(snapshot, current), span, fix)

export const currentReplacement = (snapshot: string, span: LineSpan, fix: Fix, current: string): Replacement | undefined => {
  const anchor = fixAnchor(snapshot, current, span, fix)

  return anchor.kind === "current" ? replaceLines(current, anchor, fix.lines) : undefined
}
