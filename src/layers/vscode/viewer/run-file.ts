import * as vscode from "vscode"
import { Effect } from "effect"
import { checkRun } from "../../../services/history.ts"
import { importReplies, readResultText } from "../../../services/result-file.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { resolveIn } from "../file-store.ts"
import { findFolder, inFolder } from "../workspace.ts"
import { repliesLabel, stillNeedActionLabel } from "./counts.ts"

const notify = (message: string): Effect.Effect<void> =>
  Effect.sync(() => {
    void vscode.window.showInformationMessage(message)
  })

export const revealRun = Effect.fn("revealRun")(function* (folder: string, run: string) {
  const file = yield* inFolder(folder)(checkRun(run))
  const root = yield* findFolder(folder)
  const uri = resolveIn(root.uri, file)
  yield* Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("revealInExplorer", uri)))
})

export const copyRun = Effect.fn("copyRun")(function* (folder: string, run: string) {
  const text = yield* inFolder(folder)(readResultText(run))
  yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.writeText(text)))
  yield* notify(vscode.l10n.t("Copied the review result. Paste it into the review viewer."))
})

export const importRun = Effect.fn("importRun")(function* (store: RunStore, folder: string, source: string, run: string) {
  const incoming = yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.readText()))
  const imported = yield* store.write(source, inFolder(folder)(importReplies(run, incoming)))
  yield* notify(vscode.l10n.t("Imported {0}. {1}", repliesLabel(imported.added), stillNeedActionLabel(imported.open)))
})
