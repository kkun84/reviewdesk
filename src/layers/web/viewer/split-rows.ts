import type { DiffRow } from "./diff-rows.ts"

interface SplitRow {
  readonly before: DiffRow | null
  readonly after: DiffRow | null
}

const zipBlock = (removed: ReadonlyArray<DiffRow>, added: ReadonlyArray<DiffRow>): ReadonlyArray<SplitRow> =>
  Array.from({ length: Math.max(removed.length, added.length) }, (_, at) => ({ before: removed[at] ?? null, after: added[at] ?? null }))

export const splitRows = (rows: ReadonlyArray<DiffRow>): ReadonlyArray<SplitRow> => {
  const split: Array<SplitRow> = []
  let removed: Array<DiffRow> = []
  let added: Array<DiffRow> = []

  const flush = (): void => {
    split.push(...zipBlock(removed, added))
    removed = []
    added = []
  }

  for (const row of rows) {
    if (row.kind === "context") {
      flush()
      split.push({ before: row, after: row })
    } else if (row.kind === "removed" && added.length > 0) {
      flush()
      removed.push(row)
    } else if (row.kind === "removed") {
      removed.push(row)
    } else {
      added.push(row)
    }
  }

  flush()

  return split
}
