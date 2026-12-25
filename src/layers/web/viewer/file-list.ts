import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { filesWithFindings, type FileFindings } from "../../../core/run-view.ts"

export interface FileEntry {
  readonly file: FileFindings
  readonly index: number
}

export const fileTree = (run: ReviewRun): ReadonlyArray<TreeNode<FileEntry>> =>
  buildTree(filesWithFindings(run).map((file, index) => ({ path: file.document.current.path, value: { file, index } })))

const firstEntry = (nodes: ReadonlyArray<TreeNode<FileEntry>>): FileEntry | undefined => {
  const [first] = nodes

  if (first === undefined) return undefined

  return first.kind === "file" ? first.value : firstEntry(first.children)
}

export const firstFile = (run: ReviewRun): number | null => firstEntry(fileTree(run))?.index ?? null
