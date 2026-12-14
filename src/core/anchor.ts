import { diffArrays } from "diff"
import { splitLines } from "./text.ts"

export type Anchor =
  | { readonly kind: "current"; readonly startLine: number; readonly endLine: number }
  | { readonly kind: "outdated" }
  | { readonly kind: "deleted" }

const OUTDATED: Anchor = { kind: "outdated" }

const keptLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): ReadonlyMap<number, number> => {
  const kept = new Map<number, number>()
  const next = { before: 1, after: 1 }

  for (const change of diffArrays([...before], [...after])) {
    const count = change.value.length

    if (!change.added && !change.removed) {
      for (let offset = 0; offset < count; offset += 1) kept.set(next.before + offset, next.after + offset)
    }

    if (!change.added) next.before += count

    if (!change.removed) next.after += count
  }

  return kept
}

export const anchorIn = (snapshot: string, current: string | undefined, startLine: number, endLine: number): Anchor => {
  if (current === undefined) return { kind: "deleted" }

  const kept = keptLines(splitLines(snapshot), splitLines(current))
  const start = kept.get(startLine)

  if (start === undefined) return OUTDATED

  for (let line = startLine + 1; line <= endLine; line += 1) {
    if (kept.get(line) !== start + line - startLine) return OUTDATED
  }

  return { kind: "current", startLine: start, endLine: start + endLine - startLine }
}
