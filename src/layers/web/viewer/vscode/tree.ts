import { localTimeLabel } from "../../../../core/local-time.ts"
import type { ReviewRun } from "../../../../core/review-run.ts"
import { fileTree } from "../file-list.ts"
import { flattenTree, type FileRow } from "../tree-nav.ts"
import type { VscodeState } from "./state.ts"

export const RUN_KEY = "run"

export const vscodeRows = (run: ReviewRun, state: VscodeState): ReadonlyArray<FileRow> => {
  const folded = new Set(state.folded)
  const expanded = !folded.has(RUN_KEY)

  const root: FileRow = {
    key: RUN_KEY,
    parent: null,
    depth: 0,
    folder: true,
    expanded,
    name: localTimeLabel(new Date(run.startTime)),
    entry: undefined
  }

  return expanded ? [root, ...flattenTree(fileTree(run), folded, RUN_KEY, 1)] : [root]
}
