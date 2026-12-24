import * as vscode from "vscode"
import { Effect } from "effect"
import { foldedLines } from "../../../core/folding.ts"
import { lineSpan, type LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { FindingComments } from "./finding-comments.ts"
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
  editor.selection = selection
  editor.revealRange(selection, vscode.TextEditorRevealType.InCenter)
}

export const snapshotFolder = (store: RunStore, comments: FindingComments): Effect.Effect<void> => {
  const folded = new Set(openTabUris())

  return Effect.gen(function* () {
    const editor = vscode.window.activeTextEditor

    if (editor === undefined || folded.has(editor.document.uri.toString())) return

    const { uri, lineCount } = editor.document
    const reviewed = reviewedFileAt(store, uri)

    if (reviewed === undefined) return

    const folds = foldedLines(
      lineCount,
      placedIn(reviewed).map(({ finding }) => lineSpan(finding.region))
    )

    if (folds.length === 0) return

    yield* Effect.promise(waitForFolds)

    if (vscode.window.activeTextEditor !== editor) return

    folded.add(uri.toString())
    yield* Effect.promise(() => foldLines(editor, folds))
    yield* comments.recreate(uri)
  })
}
