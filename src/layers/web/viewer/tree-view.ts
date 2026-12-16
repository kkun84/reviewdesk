import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { TreeItem } from "./refs.ts"
import type { TreeRow } from "./tree-nav.ts"
import { ViewerMessage, type Message } from "./viewer-model.ts"

const TREE_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "Home", "End", "Enter", " "])

interface Position {
  readonly pos: number
  readonly size: number
}

const treePositions = (rows: ReadonlyArray<TreeRow>): ReadonlyMap<string, Position> => {
  const siblings = new Map<string, Array<string>>()

  for (const row of rows) {
    const group = siblings.get(row.parent ?? "") ?? []
    siblings.set(row.parent ?? "", group)
    group.push(row.key)
  }

  return new Map(
    rows.map((row) => {
      const group = siblings.get(row.parent ?? "") ?? []

      return [row.key, { pos: group.indexOf(row.key) + 1, size: group.length }]
    })
  )
}

const rovingKey = (rows: ReadonlyArray<TreeRow>, focus: string | null, current: string | null): string | undefined => {
  const keys = new Set(rows.map((row) => row.key))

  if (focus !== null && keys.has(focus)) return focus

  if (current !== null && keys.has(current)) return current

  return rows[0]?.key
}

export interface RowEvents {
  readonly click: Message
  readonly dblclick?: Message
  readonly contextmenu?: (x: number, y: number) => Message
}

const expandedOf = (row: TreeRow): "true" | "false" | undefined => {
  if (!row.folder) return undefined

  return row.expanded ? "true" : "false"
}

const TreeRowItem = (
  h: Html.H<Message>,
  row: TreeRow,
  position: Position | undefined,
  tabbable: boolean,
  selected: boolean,
  events: RowEvents,
  content: View.Content<Message>
) => {
  const item = h.li
    .key(row.key)
    .ref(TreeItem.at(row.key))
    .class("tree-item", selected && "selected")
    .style({ "--depth": String(row.depth) })
    .attrs({
      role: "treeitem",
      "aria-level": String(row.depth + 1),
      "aria-setsize": String(position?.size ?? 1),
      "aria-posinset": String(position?.pos ?? 1),
      "aria-expanded": expandedOf(row),
      "aria-selected": selected ? "true" : "false",
      tabindex: tabbable ? "0" : "-1"
    })
    .on("click", events.click)
    .on("keydown", ({ key }) => (TREE_KEYS.has(key) ? ViewerMessage.PressedTreeKey({ current: row.key, key }) : undefined), {
      preventDefault: true
    })

  const withDouble = events.dblclick === undefined ? item : item.on("dblclick", events.dblclick)
  const { contextmenu } = events

  return (
    contextmenu === undefined ? withDouble : withDouble.on("contextmenu", ({ x, y }) => contextmenu(x, y), { preventDefault: true })
  ).children(content)
}

interface TreeListOptions<R extends TreeRow> {
  readonly label: string
  readonly className: string
  readonly focus: string | null
  readonly current: string | null
  readonly selected: (row: R) => boolean
  readonly events: (row: R) => RowEvents
  readonly content: (row: R) => View.Content<Message>
}

export const TreeList = <R extends TreeRow>(h: Html.H<Message>, rows: ReadonlyArray<R>, list: TreeListOptions<R>) => {
  const positions = treePositions(rows)
  const tabbable = rovingKey(rows, list.focus, list.current)

  return h.ul
    .class(list.className)
    .attrs({ role: "tree", "aria-label": list.label })
    .children(
      rows.map((row) =>
        TreeRowItem(h, row, positions.get(row.key), row.key === tabbable, list.selected(row), list.events(row), list.content(row))
      )
    )
}
