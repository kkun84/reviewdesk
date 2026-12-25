import * as vscode from "vscode"
import { Effect, Option } from "effect"
import type { LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { FindingComments } from "./finding-comments.ts"
import { foldsIn, openTabUris } from "./folds.ts"

const FOLDS_READY_WITHIN = "2 seconds"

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
    yield* comments.hiddenDuring(
      editor.document.uri,
      Effect.gen(function* () {
        const ready = yield* Effect.timeoutOption(Effect.promise(waitForFolds), FOLDS_READY_WITHIN)

        if (Option.isSome(ready) && vscode.window.activeTextEditor === editor) yield* Effect.promise(() => foldLines(editor, folds))
        else folded.delete(key)
      })
    )
  })
}
