import * as vscode from "vscode"
import { ManagedRuntime } from "effect"
import { vscodeLayer } from "../../layers/vscode/index.ts"
import { historyView } from "../../layers/vscode/viewer/history-tree.ts"
import { loadRuns, RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { findingComments, reviewDocuments } from "../../layers/vscode/viewer/documents.ts"
import { watchHistory } from "../../layers/vscode/viewer/watch.ts"
import { commands, reportFailures, type AppRuntime } from "./commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime
  const cache = new RunCache()
  context.subscriptions.push(
    reviewDocuments(cache),
    historyView(cache),
    findingComments(cache),
    watchHistory(() => void runtime.runPromise(loadRuns(cache).pipe(reportFailures("swarmReview.history")))),
    ...commands(cache, context.extension.id).map((command) => command.register(runtime))
  )
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
