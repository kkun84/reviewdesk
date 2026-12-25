export interface CommonRun {
  readonly before: number
  readonly after: number
  readonly length: number
}

interface LineMatch {
  readonly kind: "complete" | "truncated"
  readonly runs: ReadonlyArray<CommonRun>
}

const MAX_STEPS = 1_000_000

const STEPS_PER_FRONTIER = 16

const NOWHERE = -1

interface SharedLines {
  readonly ids: Array<number>
  readonly positions: Array<number>
}

interface Frontier {
  readonly fewestDeletions: number
  readonly reached: Int32Array
}

const commonPrefix = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): number => {
  let length = 0

  while (length < before.length && before[length] === after[length]) length += 1

  return length
}

const sharedLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>, from: number) => {
  const idOf = new Map<string, number>()
  const beforeIds: Array<number> = []

  for (const line of before.slice(from)) {
    const id = idOf.get(line) ?? idOf.size

    idOf.set(line, id)
    beforeIds.push(id)
  }

  const shared = new Set<number>()
  const inAfter: SharedLines = { ids: [], positions: [] }

  for (const [at, line] of after.slice(from).entries()) {
    const id = idOf.get(line)

    if (id !== undefined) {
      shared.add(id)
      inAfter.ids.push(id)
      inAfter.positions.push(from + at)
    }
  }

  const inBefore: SharedLines = { ids: [], positions: [] }

  for (const [at, id] of beforeIds.entries()) {
    if (shared.has(id)) {
      inBefore.ids.push(id)
      inBefore.positions.push(from + at)
    }
  }

  return { inBefore, inAfter }
}

const reachedWith = (frontier: Frontier, deletions: number): number => frontier.reached[deletions - frontier.fewestDeletions] ?? NOWHERE

const startAfter = (previous: Frontier | undefined, deletions: number): number =>
  previous === undefined ? 0 : Math.max(reachedWith(previous, deletions - 1) + 1, reachedWith(previous, deletions))

const exploreFrontiers = (before: ReadonlyArray<number>, after: ReadonlyArray<number>): ReadonlyArray<Frontier> | undefined => {
  const frontiers: Array<Frontier> = []
  let steps = 0

  for (let edits = 0; ; edits += 1) {
    const previous = frontiers[edits - 1]
    const fewestDeletions = Math.max(0, edits - after.length)
    const mostDeletions = Math.min(edits, before.length)
    const reached = new Int32Array(mostDeletions - fewestDeletions + 1)

    steps += STEPS_PER_FRONTIER

    for (let deletions = fewestDeletions; deletions <= mostDeletions; deletions += 1) {
      if (steps > MAX_STEPS) return undefined

      const shift = edits - 2 * deletions
      const start = startAfter(previous, deletions)
      let at = start

      while (at < before.length && before[at] === after[at + shift]) at += 1

      if (at >= before.length && at + shift >= after.length) return frontiers

      reached[deletions - fewestDeletions] = at
      steps += at - start + 1
    }

    frontiers.push({ fewestDeletions, reached })
  }
}

const traceMatches = (frontiers: ReadonlyArray<Frontier>, before: number, after: number): Int32Array => {
  const matches = new Int32Array(before).fill(NOWHERE)
  let at = before
  let deletions = (frontiers.length + before - after) / 2

  for (let edits = frontiers.length; edits >= 0; edits -= 1) {
    const previous = frontiers[edits - 1]
    const shift = edits - 2 * deletions
    const start = startAfter(previous, deletions)

    while (at > start) {
      at -= 1
      matches[at] = at + shift
    }

    if (previous !== undefined && reachedWith(previous, deletions) < start) {
      deletions -= 1
      at = start - 1
    }
  }

  return matches
}

const mergeRuns = (prefix: number, inBefore: SharedLines, inAfter: SharedLines, matches: Int32Array): ReadonlyArray<CommonRun> => {
  let open = { before: 0, after: 0, length: prefix }
  const runs = [open]

  for (const [at, before] of inBefore.positions.entries()) {
    const after = inAfter.positions[matches[at] ?? NOWHERE]

    if (after === undefined) continue

    if (before === open.before + open.length && after === open.after + open.length) {
      open.length += 1
    } else {
      open = { before, after, length: 1 }
      runs.push(open)
    }
  }

  return runs.filter((run) => run.length > 0)
}

export const matchLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): LineMatch => {
  const prefix = commonPrefix(before, after)
  const { inBefore, inAfter } = sharedLines(before, after, prefix)
  const frontiers = exploreFrontiers(inBefore.ids, inAfter.ids)

  const matches = frontiers === undefined ? new Int32Array() : traceMatches(frontiers, inBefore.ids.length, inAfter.ids.length)

  return { kind: frontiers === undefined ? "truncated" : "complete", runs: mergeRuns(prefix, inBefore, inAfter, matches) }
}
