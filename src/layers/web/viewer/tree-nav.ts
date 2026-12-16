import type { TreeNode } from "../../../core/file-tree.ts"
import type { FileEntry } from "./file-list.ts"

export interface TreeRow {
  readonly key: string
  readonly parent: string | null
  readonly depth: number
  readonly folder: boolean
  readonly expanded: boolean
}

export interface FileRow extends TreeRow {
  readonly name: string
  readonly entry: FileEntry | undefined
}

export const fileKey = (index: number): string => `file-${index}`

export const flattenTree = (
  nodes: ReadonlyArray<TreeNode<FileEntry>>,
  folded: ReadonlySet<string>,
  parent: string | null = null,
  depth = 0
): ReadonlyArray<FileRow> =>
  nodes.flatMap((node): ReadonlyArray<FileRow> => {
    if (node.kind === "file") {
      return [{ key: fileKey(node.value.index), parent, depth, folder: false, expanded: false, name: node.name, entry: node.value }]
    }

    const key = `${parent ?? ""}/${node.name}`
    const expanded = !folded.has(key)
    const row: FileRow = { key, parent, depth, folder: true, expanded, name: node.name, entry: undefined }

    return expanded ? [row, ...flattenTree(node.children, folded, key, depth + 1)] : [row]
  })

export interface TreeMove {
  readonly focus: string
  readonly toggle?: string
  readonly activate?: string
}

const step = (rows: ReadonlyArray<TreeRow>, at: number, offset: number): TreeMove | undefined => {
  const next = rows[Math.min(Math.max(at + offset, 0), rows.length - 1)]

  return next === undefined ? undefined : { focus: next.key }
}

const right = (rows: ReadonlyArray<TreeRow>, at: number, row: TreeRow): TreeMove => {
  if (!row.folder) return { focus: row.key }

  return row.expanded ? (step(rows, at, 1) ?? { focus: row.key }) : { focus: row.key, toggle: row.key }
}

const left = (row: TreeRow): TreeMove => {
  if (row.folder && row.expanded) return { focus: row.key, toggle: row.key }

  return { focus: row.parent ?? row.key }
}

const activate = (row: TreeRow): TreeMove => (row.folder ? { focus: row.key, toggle: row.key } : { focus: row.key, activate: row.key })

export const treeMove = (rows: ReadonlyArray<TreeRow>, current: string, key: string): TreeMove | undefined => {
  const at = rows.findIndex((row) => row.key === current)
  const row = rows[at]

  if (row === undefined) return rows[0] === undefined ? undefined : { focus: rows[0].key }

  switch (key) {
    case "ArrowDown":
      return step(rows, at, 1)
    case "ArrowUp":
      return step(rows, at, -1)
    case "Home":
      return step(rows, 0, 0)
    case "End":
      return step(rows, rows.length - 1, 0)
    case "ArrowRight":
      return right(rows, at, row)
    case "ArrowLeft":
      return left(row)
    case "Enter":
    case " ":
      return activate(row)
    default:
      return undefined
  }
}

export const toggled = (keys: ReadonlyArray<string>, key: string): ReadonlyArray<string> =>
  keys.includes(key) ? keys.filter((kept) => kept !== key) : [...keys, key]
