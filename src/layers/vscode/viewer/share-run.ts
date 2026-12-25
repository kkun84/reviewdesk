import * as vscode from "vscode"
import { Effect } from "effect"
import { importReplies, readResultText } from "../../../services/result-file.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { inFolder } from "../workspace.ts"
import { repliesLabel, stillNeedActionLabel } from "./counts.ts"

const inform = (message: string): Effect.Effect<void> =>
  Effect.sync(() => {
    void vscode.window.showInformationMessage(message)
  })

export const copyRun = Effect.fn("copyRun")(function* (folder: string, file: string) {
  const text = yield* inFolder(folder)(readResultText(file))
  yield* Effect.promise(() => vscode.env.clipboard.writeText(text))
  yield* inform(vscode.l10n.t("Copied the review result. Paste it into the review viewer."))
})

interface HistoryFile {
  readonly folder: { readonly key: string }
  readonly file: string
  readonly source: string
}

export const importRun = Effect.fn("importRun")(function* (store: RunStore, { folder, file, source }: HistoryFile) {
  const incoming = yield* Effect.promise(() => vscode.env.clipboard.readText())
  const { imported, open } = yield* store.write(source, inFolder(folder.key)(importReplies(file, incoming)))
  yield* inform(vscode.l10n.t("Imported {0}. {1}", repliesLabel(imported), stillNeedActionLabel(open)))
})
