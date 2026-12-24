import type * as vscode from "vscode"
import { Effect, ManagedRuntime } from "effect"
import { initializeCommentStyle } from "../../layers/vscode/comment-style.ts"
import { vscodeLayer } from "../../layers/vscode/index.ts"
import { reviewViewer } from "../../layers/vscode/viewer/index.ts"
import { reportFailures, type AppRuntime } from "./commands.ts"
import { registerCommands } from "./register-commands.ts"

let current: AppRuntime | undefined

export const activate = (context: vscode.ExtensionContext): void => {
  const runtime: AppRuntime = ManagedRuntime.make(vscodeLayer)
  current = runtime

  const { store, comments, disposable } = reviewViewer(
    (id) => (effect) => Effect.promise(() => runtime.runPromise(effect.pipe(reportFailures(id))))
  )

  context.subscriptions.push(disposable, ...registerCommands(runtime, store, comments, context.extension.id))

  void runtime.runPromise(initializeCommentStyle(context.globalState).pipe(reportFailures("reviewdesk.commentStyle")))
}

export const deactivate = (): Promise<void> | undefined => {
  const runtime = current
  current = undefined

  return runtime?.dispose()
}
