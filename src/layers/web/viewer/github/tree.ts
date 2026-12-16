import { buildTree, type TreeNode } from "../../../../core/file-tree.ts"
import type { ReviewRun } from "../../../../core/review-run.ts"
import { filesWithFindings, type FileFindings } from "../../../../core/run-view.ts"
import type { FileEntry } from "../file-list.ts"
import { flattenTree, type FileRow } from "../tree-nav.ts"
import type { GithubState } from "./state.ts"

const matches = (file: FileFindings, filter: string): boolean => file.path.toLowerCase().includes(filter.trim().toLowerCase())

const githubTree = (run: ReviewRun, filter: string): ReadonlyArray<TreeNode<FileEntry>> =>
  buildTree(filesWithFindings(run).flatMap((file, index) => (matches(file, filter) ? [{ path: file.path, value: { file, index } }] : [])))

export const githubRows = (run: ReviewRun, state: GithubState): ReadonlyArray<FileRow> =>
  flattenTree(githubTree(run, state.filter), new Set(state.folded))

export const orderedFiles = (run: ReviewRun): ReadonlyArray<FileEntry> =>
  flattenTree(githubTree(run, ""), new Set()).flatMap((row) => (row.entry === undefined ? [] : [row.entry]))
