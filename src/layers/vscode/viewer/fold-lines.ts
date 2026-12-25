import * as vscode from "vscode"
import { Effect } from "effect"
import type { LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { FindingComments } from "./finding-comments.ts"
import { foldsIn } from "./folds.ts"

const openTabUris = (): ReadonlyArray<string> =>
  vscode.window.tabGroups.all.flatMap(({ tabs }) =>
    tabs.flatMap(({ input }) => (input instanceof vscode.TabInputText ? [input.uri.toString()] : []))
  )

const waitForFolds = (): Thenable<unknown> => vscode.commands.executeCommand("editor.fold", { selectionLines: [], levels: 1 })

const foldLines = async (editor: vscode.TextEditor, folds: ReadonlyArray<LineSpan>): Promise<void> => {
  const { selection } = editor
  editor.selections = folds.map(({ startLine, endLine }) => new vscode.Selection(startLine - 1, 0, endLine, 0))
  await vscode.commands.executeCommand("editor.createFoldingRangeFromSelection")
  editor.selection = selection
  editor.revealRange(selection, vscode.TextEditorRevealType.InCenter)
}

export const snapshotFolder = (store: RunStore, comments: FindingComments): Effect.Effect<void> => {
  const folded = new Set(openTabUris())

  return Effect.gen(function* () {
    const editor = vscode.window.activeTextEditor
    const key = editor?.document.uri.toString()

    if (editor === undefined || key === undefined || folded.has(key)) return

    const folds = foldsIn(store, editor.document)

    if (folds.length === 0) return

    folded.add(key)
    yield* Effect.promise(waitForFolds)

    if (vscode.window.activeTextEditor !== editor) {
      folded.delete(key)

      return
    }

    yield* Effect.promise(() => foldLines(editor, folds))
    yield* comments.recreate(editor.document.uri)
  })
}
