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

const MAX_EDIT_LENGTH = 500

interface FilteredLines {
  readonly before: ReadonlyArray<string>
  readonly after: ReadonlyArray<string>
  readonly aMap: Array<number>
  readonly bMap: Array<number>
}

const filterCommonLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>, prefix: number): FilteredLines => {
  const inBefore = new Set<string>()

  for (let i = prefix; i < before.length; i += 1) inBefore.add(before[i] ?? "")

  const inAfter = new Set<string>()
  const bMap: Array<number> = []

  for (let j = prefix; j < after.length; j += 1) {
    const line = after[j] ?? ""

    if (inBefore.has(line)) {
      inAfter.add(line)
      bMap.push(j)
    }
  }

  const aMap: Array<number> = []

  for (let i = prefix; i < before.length; i += 1) {
    if (inAfter.has(before[i] ?? "")) aMap.push(i)
  }

  return { before, after, aMap, bMap }
}

const sameLine = (filtered: FilteredLines, aIndex: number, bIndex: number): boolean =>
  filtered.before[filtered.aMap[aIndex] ?? 0] === filtered.after[filtered.bMap[bIndex] ?? 0]

const at = (values: Int32Array, index: number): number => values[index] ?? 0

const chooseX = (v: Int32Array, idx: number, k: number, d: number): number =>
  k === -d || (k !== d && at(v, idx - 1) < at(v, idx + 1)) ? at(v, idx + 1) : at(v, idx - 1) + 1

const backtrackMyers = (trace: ReadonlyArray<Int32Array>, filtered: FilteredLines, result: Int32Array, offset: number): Int32Array => {
  const { aMap, bMap } = filtered
  let x = aMap.length
  let y = bMap.length

  for (let d = trace.length - 1; d >= 0; d -= 1) {
    const v = trace[d]

    if (v === undefined) break

    const k = x - y
    const prevK = k === -d || (k !== d && at(v, offset + k - 1) < at(v, offset + k + 1)) ? k + 1 : k - 1
    const prevX = at(v, offset + prevK)
    const prevY = prevX - prevK

    while (x > prevX && y > prevY) {
      x -= 1
      y -= 1
      result[aMap[x] ?? 0] = bMap[y] ?? -1
    }

    if (d > 0) {
      x = prevX
      y = prevY
    }
  }

  return result
}

const forwardMyers = (filtered: FilteredLines, result: Int32Array): Int32Array => {
  const n = filtered.aMap.length
  const m = filtered.bMap.length
  const maxD = Math.min(n + m, MAX_EDIT_LENGTH)
  const offset = maxD + 1
  const v = new Int32Array(2 * maxD + 3)
  const trace: Array<Int32Array> = []

  for (let d = 0; d <= maxD; d += 1) {
    trace.push(v.slice())

    for (let k = -d; k <= d; k += 2) {
      const idx = offset + k
      let x = d === 0 ? 0 : chooseX(v, idx, k, d)
      let y = x - k

      while (x < n && y < m && sameLine(filtered, x, y)) {
        x += 1
        y += 1
      }

      v[idx] = x

      if (x >= n && y >= m) {
        return backtrackMyers(trace, filtered, result, offset)
      }
    }
  }

  return result
}

const keptLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): Int32Array => {
  const bLen = before.length
  const aLen = after.length
  const result = new Int32Array(bLen).fill(-1)

  let prefix = 0

  while (prefix < bLen && prefix < aLen && before[prefix] === after[prefix]) {
    result[prefix] = prefix
    prefix += 1
  }

  if (prefix === bLen || prefix === aLen) return result

  const filtered = filterCommonLines(before, after, prefix)

  return filtered.aMap.length === 0 || filtered.bMap.length === 0 ? result : forwardMyers(filtered, result)
}

const lookupAnchor = (kept: Int32Array, startLine: number, endLine: number): Anchor => {
  const start = kept[startLine - 1]

  if (start === undefined || start < 0) return OUTDATED

  for (let line = startLine + 1; line <= endLine; line += 1) {
    if (kept[line - 1] !== start + line - startLine) return OUTDATED
  }

  return { kind: "current", startLine: start + 1, endLine: start + 1 + endLine - startLine }
}

export const createAnchor = (snapshot: string, current: string | undefined): LineAnchor => {
  let beforeCache: ReadonlyArray<string> | undefined
  let afterCache: ReadonlyArray<string> | undefined
  let keptCache: Int32Array | undefined

  const snapshotLines = (): ReadonlyArray<string> => (beforeCache ??= splitLines(snapshot))

  const currentLines = (): ReadonlyArray<string> | undefined =>
    current === undefined ? undefined : current === snapshot ? snapshotLines() : (afterCache ??= splitLines(current))

  const anchor = (startLine: number, endLine: number): Anchor => {
    if (current === undefined) return DELETED

    if (snapshot === current) {
      return startLine >= 1 && endLine <= snapshotLines().length ? { kind: "current", startLine, endLine } : OUTDATED
    }

    keptCache ??= keptLines(snapshotLines(), currentLines() ?? [])

    return lookupAnchor(keptCache, startLine, endLine)
  }

  return { anchor, snapshotLines, currentLines }
}

export const anchorIn = (snapshot: string, current: string | undefined, startLine: number, endLine: number): Anchor =>
  createAnchor(snapshot, current).anchor(startLine, endLine)
