import * as vscode from "vscode"
import { Effect } from "effect"
import { anchorIn } from "../../../core/anchor.ts"
import { documentText, workspacePathOf } from "../../../core/document-ref.ts"
import { baseName } from "../../../core/paths.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { InvalidCommandArguments, NotInWorkspace } from "../command-errors.ts"
import { folderKeyOf } from "../workspace.ts"
import { parseDocumentUri } from "./document-uri.ts"
import { attemptOpen, lineStart, shownRun } from "./open.ts"

const cursorLine = (uri: vscode.Uri): number | undefined => {
  const editor = vscode.window.activeTextEditor

  return editor?.document.uri.toString() === uri.toString() ? editor.selection.active.line : undefined
}

export const openWorkspaceFile = Effect.fn("openWorkspaceFile")(function* (store: RunStore, uri: vscode.Uri) {
  const ref = parseDocumentUri(uri)

  if (ref?.kind !== "file") return yield* new InvalidCommandArguments({ detail: `not a file of a review result: ${uri.toString()}` })

  const run = yield* shownRun(store, ref.source)
  const folder = folderKeyOf(ref.source)
  const path = workspacePathOf(run, ref)

  if (folder === undefined || path === undefined) return yield* new NotInWorkspace({ file: baseName(uri.path) })

  const line = cursorLine(uri)

  return yield* attemptOpen(path, async () => {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(vscode.Uri.parse(folder), path))
    const anchor = line === undefined ? undefined : anchorIn(documentText(run, ref) ?? "", document.getText(), line + 1, line + 1)

    await vscode.window.showTextDocument(document, anchor?.kind === "current" ? { selection: lineStart(anchor.startLine - 1) } : {})
  })
})
