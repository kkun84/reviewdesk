import { confirmAndDeleteRun } from "../../layers/vscode/viewer/delete-run.ts"
import { copyRun, importRun, revealRun } from "../../layers/vscode/viewer/run-file.ts"
import { defineCommand, RunNodeArgs } from "./commands.ts"

export const runCommands = () => [
  defineCommand("reviewdesk.deleteRun", "run.delete", RunNodeArgs, ({ value: run }) => confirmAndDeleteRun(run.folder.key, run)),
  defineCommand("reviewdesk.revealRun", "run.reveal", RunNodeArgs, ({ value: run }) => revealRun(run.folder.key, run.file)),
  defineCommand("reviewdesk.copyRun", "run.share", RunNodeArgs, ({ value: run }) => copyRun(run.folder.key, run.file)),
  defineCommand("reviewdesk.importRun", "run.import-replies", RunNodeArgs, ({ value: run }) => importRun(run.folder.key, run.file))
]
