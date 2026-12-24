import type * as vscode from "vscode"
import { ManagedRuntime } from "effect"
import { initializeCommentStyle } from "../../layers/vscode/comment-style.ts"
import { vscodeLayer, type AppRuntime } from "../../layers/vscode/index.ts"
import { reviewViewer } from "../../layers/vscode/viewer/index.ts"
import { reportFailures } from "./commands.ts"
import { registerCommands } from "./register-commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime
  const { store, comments, disposable } = reviewViewer(runtime, reportFailures)

  context.subscriptions.push(disposable, ...registerCommands(runtime, store, comments, context.extension.id))

  runtime.runFork(initializeCommentStyle(context.globalState).pipe(reportFailures("reviewdesk.commentStyle")))
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
