import { matchLines } from "../../../core/line-match.ts"

export type DiffRow =
  | { readonly kind: "context"; readonly before: number; readonly after: number; readonly text: string }
  | { readonly kind: "added"; readonly before: null; readonly after: number; readonly text: string }
  | { readonly kind: "removed"; readonly before: number; readonly after: null; readonly text: string }

export const diffRows = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): ReadonlyArray<DiffRow> | undefined => {
  const { kind, runs } = matchLines(before, after)

  if (kind === "truncated") return undefined

  const rows: Array<DiffRow> = []
  const next = { before: 0, after: 0 }

  for (const run of [...runs, { before: before.length, after: after.length, length: 0 }]) {
    for (const text of before.slice(next.before, run.before)) {
      rows.push({ kind: "removed", before: next.before, after: null, text })
      next.before += 1
    }

    for (const text of after.slice(next.after, run.after)) {
      rows.push({ kind: "added", before: null, after: next.after, text })
      next.after += 1
    }

    for (const text of after.slice(run.after, run.after + run.length)) {
      rows.push({ kind: "context", before: next.before, after: next.after, text })
      next.before += 1
      next.after += 1
    }
  }

  return rows
}
