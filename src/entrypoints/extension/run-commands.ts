import * as vscode from "vscode"
import { Effect } from "effect"
import { repliesLabel, stillNeedActionLabel } from "../../layers/vscode/viewer/counts.ts"
import { confirmAndDeleteRun } from "../../layers/vscode/viewer/delete-run.ts"
import { revealRun } from "../../layers/vscode/viewer/run-file.ts"
import { inFolder } from "../../layers/vscode/workspace.ts"
import { importReplies, readResultText } from "../../services/result-file.ts"
import type { RunStore } from "../../services/run-store.ts"
import { defineCommand, RunNodeArgs } from "./commands.ts"

const notify = (message: string): Effect.Effect<void> =>
  Effect.sync(() => {
    void vscode.window.showInformationMessage(message)
  })

export const runCommands = (store: RunStore) => [
  defineCommand("reviewdesk.deleteRun", "run.delete", RunNodeArgs, ({ value: run }) => confirmAndDeleteRun(run.folder.key, run)),
  defineCommand("reviewdesk.revealRun", "run.reveal", RunNodeArgs, ({ value: run }) => revealRun(run.folder.key, run.file)),
  defineCommand("reviewdesk.copyRun", "run.share", RunNodeArgs, ({ value: run }) =>
    inFolder(run.folder.key)(readResultText(run.file)).pipe(
      Effect.flatMap((text) => Effect.promise(() => Promise.resolve(vscode.env.clipboard.writeText(text)))),
      Effect.flatMap(() => notify(vscode.l10n.t("Copied the review result. Paste it into the review viewer.")))
    )
  ),
  defineCommand("reviewdesk.importRun", "run.import-replies", RunNodeArgs, ({ value: run }) =>
    Effect.gen(function* () {
      const incoming = yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.readText()))
      const imported = yield* store.write(run.source, inFolder(run.folder.key)(importReplies(run.file, incoming)))
      yield* notify(vscode.l10n.t("Imported {0}. {1}", repliesLabel(imported.added), stillNeedActionLabel(imported.open)))
    })
  )
]
