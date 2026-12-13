import * as vscode from "vscode"
import { ManagedRuntime } from "effect"
import { vscodeLayer } from "../../layers/vscode/index.ts"
import { historyView } from "../../layers/vscode/viewer/history-tree.ts"
import { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { artifactDocuments, findingComments } from "../../layers/vscode/viewer/artifact-documents.ts"
import { watchHistory } from "../../layers/vscode/viewer/watch.ts"
import { commands, refresh, reportFailures, type AppRuntime } from "./commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime
  const cache = new RunCache()
  context.subscriptions.push(
    artifactDocuments(cache),
    historyView(cache),
    findingComments(cache),
    watchHistory(() => void runtime.runPromise(refresh(cache).pipe(reportFailures("swarmReview.refresh")))),
    ...commands(cache, context.extension.id).map((command) => command.register(runtime))
  )
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
