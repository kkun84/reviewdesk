import { Schema } from "effect"
import { confirmAndDeleteRun } from "../../layers/vscode/viewer/delete-run.ts"
import { revealRun } from "../../layers/vscode/viewer/run-file.ts"
import { copyRun, importRun } from "../../layers/vscode/viewer/share-run.ts"
import type { RunStore } from "../../services/run-store.ts"
import { defineCommand } from "./commands.ts"

const RunNodeArgs = Schema.Struct({
  value: Schema.Struct({
    kind: Schema.Literal("run"),
    source: Schema.String,
    folder: Schema.Struct({ key: Schema.String }),
    file: Schema.String,
    id: Schema.String
  })
})

export const runCommands = (store: RunStore) => [
  defineCommand("reviewdesk.deleteRun", "run.delete", RunNodeArgs, ({ value: run }) => confirmAndDeleteRun(run.folder.key, run)),
  defineCommand("reviewdesk.revealRun", "run.reveal", RunNodeArgs, ({ value: run }) => revealRun(run.folder.key, run.file)),
  defineCommand("reviewdesk.copyRun", "run.share", RunNodeArgs, ({ value: run }) => copyRun(run.folder.key, run.file)),
  defineCommand("reviewdesk.importRun", "run.import-replies", RunNodeArgs, ({ value: run }) => importRun(store, run))
]
