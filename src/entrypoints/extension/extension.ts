import * as vscode from "vscode"
import { ManagedRuntime } from "effect"
import { vscodeLayer } from "../../layers/vscode/index.ts"
import { historyView } from "../../layers/vscode/viewer/history-tree.ts"
import { loadRuns, reloadScheduler, RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { reviewDocuments } from "../../layers/vscode/viewer/documents.ts"
import { watchHistory, watchWorkspaceFiles } from "../../layers/vscode/viewer/watch.ts"
import { commands, reportFailures, type AppRuntime } from "./commands.ts"
import { findingCommands } from "./finding-commands.ts"
import { runCommands } from "./run-commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime
  const cache = new RunCache()
  const documents = reviewDocuments(cache)
  const { comments } = documents
  const reloadHistory = reloadScheduler(cache, () => runtime.runPromise(loadRuns(cache).pipe(reportFailures("swarmReview.history"))))

  context.subscriptions.push(
    documents.disposable,
    historyView(cache),
    watchWorkspaceFiles(comments.reanchor),
    watchHistory(reloadHistory),
    ...[...commands(cache, context.extension.id), ...runCommands(), ...findingCommands(cache, comments)].map((command) =>
      command.register(runtime)
    )
  )
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
