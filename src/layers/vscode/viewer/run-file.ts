import * as vscode from "vscode"
import { Effect } from "effect"
import { checkRun } from "../../../services/history.ts"
import { resolveIn } from "../file-store.ts"
import { findFolder, inFolder } from "../workspace.ts"

export const runFileUri = Effect.fn("runFileUri")(function* (folder: string, run: string) {
  const file = yield* inFolder(folder)(checkRun(run))
  const root = yield* findFolder(folder)

  return resolveIn(root.uri, file)
})

export const revealRun = Effect.fn("revealRun")(function* (folder: string, run: string) {
  const uri = yield* runFileUri(folder, run)
  yield* Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("revealInExplorer", uri)))
})
