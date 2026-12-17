import * as vscode from "vscode"
import { Effect } from "effect"
import { repliesLabel, stillNeedActionLabel } from "../../layers/vscode/viewer/counts.ts"
import { confirmAndDeleteRun } from "../../layers/vscode/viewer/delete-run.ts"
import { revealRun } from "../../layers/vscode/viewer/run-file.ts"
import { inFolder } from "../../layers/vscode/workspace.ts"
import { importReplies, readResultText } from "../../services/result-file.ts"
import { defineCommand, RunNodeArgs } from "./commands.ts"

const notify = (message: string): Effect.Effect<void> =>
  Effect.sync(() => {
    void vscode.window.showInformationMessage(message)
  })

export const runCommands = () => [
  defineCommand("swarmReview.deleteRun", "run.delete", RunNodeArgs, ({ folder, entry }) => confirmAndDeleteRun(folder.key, entry)),
  defineCommand("swarmReview.revealRun", "run.reveal", RunNodeArgs, ({ folder, entry }) => revealRun(folder.key, entry.file)),
  defineCommand("swarmReview.copyRun", "run.share", RunNodeArgs, ({ folder, entry }) =>
    inFolder(folder.key)(readResultText(entry.file)).pipe(
      Effect.flatMap((text) => Effect.promise(() => Promise.resolve(vscode.env.clipboard.writeText(text)))),
      Effect.flatMap(() => notify(vscode.l10n.t("Copied the review result. Paste it into the review viewer.")))
    )
  ),
  defineCommand("swarmReview.importRun", "run.import-replies", RunNodeArgs, ({ folder, entry }) =>
    Effect.gen(function* () {
      const incoming = yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.readText()))
      const imported = yield* inFolder(folder.key)(importReplies(entry.file, incoming))
      yield* notify(vscode.l10n.t("Imported {0}. {1}", repliesLabel(imported.added), stillNeedActionLabel(imported.open)))
    })
  )
]
