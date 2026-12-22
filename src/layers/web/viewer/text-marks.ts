import type { TextRange } from "../../../core/run-view.ts"

export interface Segment {
  readonly text: string
  readonly marked: boolean
}

const spanOn = (line: number, length: number, range: TextRange): readonly [number, number] | undefined =>
  line < range.startLine || line > range.endLine
    ? undefined
    : [line === range.startLine ? range.startCharacter : 0, line === range.endLine ? range.endCharacter : length]

export const lineSegments = (text: string, line: number, ranges: ReadonlyArray<TextRange>): ReadonlyArray<Segment> => {
  const marked = Array.from({ length: text.length }, () => false)

  for (const range of ranges) {
    const span = spanOn(line, text.length, range)

    if (span !== undefined) marked.fill(true, span[0], span[1])
  }

  const segments: Array<Segment> = []

  for (const [at, isMarked] of marked.entries()) {
    const last = segments.at(-1)

    if (last?.marked === isMarked) {
      segments[segments.length - 1] = { text: last.text + (text[at] ?? ""), marked: isMarked }
    } else {
      segments.push({ text: text[at] ?? "", marked: isMarked })
    }
  }

  return segments
}
