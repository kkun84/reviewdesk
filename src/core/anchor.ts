import { matchLines, type CommonRun } from "./line-match.ts"
import { splitLines } from "./text.ts"

export type Anchor =
  | { readonly kind: "current"; readonly startLine: number; readonly endLine: number }
  | { readonly kind: "outdated" }
  | { readonly kind: "deleted" }

export interface LineAnchor {
  readonly anchor: (startLine: number, endLine: number) => Anchor
  readonly snapshotLines: () => ReadonlyArray<string>
  readonly currentLines: () => ReadonlyArray<string> | undefined
}

const OUTDATED: Anchor = { kind: "outdated" }

const DELETED: Anchor = { kind: "deleted" }

const lookupAnchor = (runs: ReadonlyArray<CommonRun>, startLine: number, endLine: number): Anchor => {
  const run = runs.find((candidate) => candidate.before < startLine && endLine <= candidate.before + candidate.length)

  if (run === undefined) return OUTDATED

  const shift = run.after - run.before

  return { kind: "current", startLine: startLine + shift, endLine: endLine + shift }
}

export const createAnchor = (snapshot: string, current: string | undefined): LineAnchor => {
  let beforeCache: ReadonlyArray<string> | undefined
  let afterCache: ReadonlyArray<string> | undefined
  let runsCache: ReadonlyArray<CommonRun> | undefined

  const snapshotLines = (): ReadonlyArray<string> => (beforeCache ??= splitLines(snapshot))

  const currentLines = (): ReadonlyArray<string> | undefined =>
    current === undefined ? undefined : current === snapshot ? snapshotLines() : (afterCache ??= splitLines(current))

  const anchor = (startLine: number, endLine: number): Anchor => {
    const now = currentLines()

    if (now === undefined) return DELETED

    runsCache ??= matchLines(snapshotLines(), now).runs

    return lookupAnchor(runsCache, startLine, endLine)
  }

  return { anchor, snapshotLines, currentLines }
}

export const anchorIn = (snapshot: string, current: string | undefined, startLine: number, endLine: number): Anchor =>
  createAnchor(snapshot, current).anchor(startLine, endLine)
