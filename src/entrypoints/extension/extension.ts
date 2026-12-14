import * as vscode from "vscode"
import { ManagedRuntime } from "effect"
import { vscodeLayer } from "../../layers/vscode/index.ts"
import { historyView } from "../../layers/vscode/viewer/history-tree.ts"
import { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { findingComments, reviewDocuments } from "../../layers/vscode/viewer/documents.ts"
import { watchHistory } from "../../layers/vscode/viewer/watch.ts"
import { commands, refresh, reportFailures, type AppRuntime } from "./commands.ts"
import { findingCommands } from "./finding-commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime
  const cache = new RunCache()
  const comments = findingComments(cache)
  context.subscriptions.push(
    reviewDocuments(cache, comments),
    historyView(cache),
    comments.disposable,
    watchHistory(() => void runtime.runPromise(refresh(cache).pipe(reportFailures("swarmReview.refresh")))),
    ...[...commands(cache, context.extension.id), ...findingCommands(cache, comments)].map((command) => command.register(runtime))
  )
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
