import { diffArrays } from "diff"

export interface DiffRow {
  readonly kind: "context" | "added" | "removed"
  readonly before: number | null
  readonly after: number | null
  readonly text: string
}

export const diffRows = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): ReadonlyArray<DiffRow> => {
  const rows: Array<DiffRow> = []
  const next = { before: 0, after: 0 }

  for (const change of diffArrays([...before], [...after])) {
    for (const text of change.value) {
      if (change.removed) {
        rows.push({ kind: "removed", before: next.before, after: null, text })
        next.before += 1
      } else if (change.added) {
        rows.push({ kind: "added", before: null, after: next.after, text })
        next.after += 1
      } else {
        rows.push({ kind: "context", before: next.before, after: next.after, text })
        next.before += 1
        next.after += 1
      }
    }
  }

  return rows
}
