interface FolderNode<A> {
  readonly kind: "folder"
  readonly name: string
  readonly children: ReadonlyArray<TreeNode<A>>
}

interface FileNode<A> {
  readonly kind: "file"
  readonly name: string
  readonly path: string
  readonly value: A
}

export type TreeNode<A> = FolderNode<A> | FileNode<A>

interface MutableFolder<A> {
  readonly folders: Map<string, MutableFolder<A>>
  readonly files: Array<FileNode<A>>
}

const folderNode = <A>(name: string, folder: MutableFolder<A>): FolderNode<A> => {
  const [only, ...others] = folder.folders

  return only !== undefined && others.length === 0 && folder.files.length === 0
    ? folderNode(`${name}/${only[0]}`, only[1])
    : { kind: "folder", name, children: freeze(folder) }
}

const freeze = <A>(folder: MutableFolder<A>): ReadonlyArray<TreeNode<A>> => [
  ...[...folder.folders.entries()].toSorted(([left], [right]) => left.localeCompare(right)).map(([name, child]) => folderNode(name, child)),
  ...folder.files.toSorted((left, right) => left.name.localeCompare(right.name))
]

export const buildTree = <A>(entries: ReadonlyArray<{ readonly path: string; readonly value: A }>): ReadonlyArray<TreeNode<A>> => {
  const root: MutableFolder<A> = { folders: new Map(), files: [] }

  for (const entry of entries) {
    const slash = entry.path.lastIndexOf("/")
    const name = entry.path.slice(slash + 1)
    let folder = root

    for (const segment of slash === -1 ? [] : entry.path.slice(0, slash).split("/")) {
      const next = folder.folders.get(segment) ?? { folders: new Map(), files: [] }
      folder.folders.set(segment, next)
      folder = next
    }

    folder.files.push({ kind: "file", name, path: entry.path, value: entry.value })
  }

  return freeze(root)
}
