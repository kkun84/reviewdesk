interface ResultRow {
  readonly source: string
}

export interface HistoryFolder<Run extends ResultRow> {
  readonly key: string
  readonly name: string
  readonly runs: ReadonlyArray<Run>
}

interface WorkspaceRow {
  readonly kind: "workspace"
  readonly name: string
}

export interface HistoryRow<Run extends ResultRow> {
  readonly kind: "row"
  readonly key: string
  readonly value: WorkspaceRow | Run
  readonly children: ReadonlyArray<HistoryRow<Run>>
}

interface ShownRow<Run extends ResultRow> {
  readonly kind: "row"
  readonly key: string
  value: WorkspaceRow | Run
  children: ReadonlyArray<ShownRow<Run>>
}

type StaleRows<Run extends ResultRow> = "all" | ReadonlyArray<HistoryRow<Run>>

const runRows = <Run extends ResultRow>(folder: HistoryFolder<Run>): ReadonlyArray<HistoryRow<Run>> =>
  folder.runs.map((run) => ({ kind: "row", key: `${folder.key}#${run.source}`, value: run, children: [] }))

const rowsOf = <Run extends ResultRow>(folders: ReadonlyArray<HistoryFolder<Run>>): ReadonlyArray<HistoryRow<Run>> => {
  const [only, ...rest] = folders

  return only !== undefined && rest.length === 0
    ? runRows(only)
    : folders.map((folder) => ({
        kind: "row",
        key: folder.key,
        value: { kind: "workspace", name: folder.name },
        children: runRows(folder)
      }))
}

export class HistoryRows<Run extends ResultRow> {
  private rows: ReadonlyArray<ShownRow<Run>> = []
  private readonly same: (before: WorkspaceRow | Run, after: WorkspaceRow | Run) => boolean

  constructor(same: (before: WorkspaceRow | Run, after: WorkspaceRow | Run) => boolean) {
    this.same = same
  }

  get top(): ReadonlyArray<HistoryRow<Run>> {
    return this.rows
  }

  update(folders: ReadonlyArray<HistoryFolder<Run>>): StaleRows<Run> {
    const next = rowsOf(folders)
    const stale = this.staleRows(this.rows, next)
    const shown = new Map(this.rows.flatMap((row) => [row, ...row.children]).map((row) => [row.key, row]))
    this.rows = next.map((row) => this.show(row, shown))

    return stale
  }

  private staleRows(before: ReadonlyArray<ShownRow<Run>>, after: ReadonlyArray<HistoryRow<Run>>): StaleRows<Run> {
    const kept = after.flatMap((row, at) => {
      const shown = before[at]

      return shown?.key === row.key ? [{ shown, row }] : []
    })

    if (kept.length !== after.length || before.length !== after.length) return "all"

    return kept.flatMap(({ shown, row }) => {
      const stale = this.same(shown.value, row.value) ? this.staleRows(shown.children, row.children) : "all"

      return stale === "all" ? [shown] : stale
    })
  }

  private show(row: HistoryRow<Run>, shown: ReadonlyMap<string, ShownRow<Run>>): ShownRow<Run> {
    const kept = shown.get(row.key) ?? { kind: "row", key: row.key, value: row.value, children: [] }
    kept.value = row.value
    kept.children = row.children.map((child) => this.show(child, shown))

    return kept
  }
}
