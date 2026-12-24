import * as vscode from "vscode"
import { foldedLines } from "../../../core/folding.ts"
import { lineSpan, type LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { placedIn, reviewedFileAt } from "./reviewed-file.ts"

const openTabUris = (): ReadonlyArray<string> =>
  vscode.window.tabGroups.all.flatMap(({ tabs }) =>
    tabs.flatMap(({ input }) => (input instanceof vscode.TabInputText ? [input.uri.toString()] : []))
  )

const waitForFolds = (): Thenable<unknown> => vscode.commands.executeCommand("editor.fold", { selectionLines: [], levels: 1 })

const foldLines = async (editor: vscode.TextEditor, folds: ReadonlyArray<LineSpan>): Promise<void> => {
  const { selection } = editor
  editor.selections = folds.map(({ startLine, endLine }) => new vscode.Selection(Math.max(0, startLine - 2), 0, endLine, 0))
  await vscode.commands.executeCommand("editor.createFoldingRangeFromSelection")
  await vscode.commands.executeCommand("workbench.action.collapseAllComments")
  await vscode.commands.executeCommand("workbench.action.expandUnresolvedComments")
  editor.selection = selection
  editor.revealRange(selection, vscode.TextEditorRevealType.InCenter)
}

export const snapshotFolder = (store: RunStore): (() => Promise<void>) => {
  const folded = new Set(openTabUris())

  return async () => {
    const editor = vscode.window.activeTextEditor

    if (editor === undefined || folded.has(editor.document.uri.toString())) return

    const reviewed = reviewedFileAt(store, editor.document.uri)

    if (reviewed === undefined) return

    const folds = foldedLines(
      editor.document.lineCount,
      placedIn(reviewed).map(({ finding }) => lineSpan(finding.region))
    )

    if (folds.length === 0) return

    await waitForFolds()

    if (vscode.window.activeTextEditor !== editor) return

    folded.add(editor.document.uri.toString())
    await foldLines(editor, folds)
  }
}
