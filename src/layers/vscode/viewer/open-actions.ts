import * as vscode from "vscode"
import { Effect } from "effect"
import { baseName } from "../../../core/paths.ts"
import { FileAccessFailed, InvalidCommandArguments, NotARun, NotInWorkspace } from "../../../services/errors.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { openOverview, openTarget, openWorkspaceFile, overviewOf, runSourceOf, workspaceFileOf, type OpenTarget } from "./open.ts"

const loadedRun = (store: RunStore, source: string, file: string) =>
  Effect.fromNullishOr(store.run(source)).pipe(Effect.mapError(() => new NotARun({ file })))

export const openExtensionSettings = (extensionId: string): Effect.Effect<unknown> =>
  Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${extensionId}`)))

export const openSnapshot = Effect.fnUntraced(function* (store: RunStore, target: OpenTarget) {
  const run = yield* loadedRun(store, target.source, target.source)

  const opened = yield* Effect.tryPromise({
    try: () => openTarget(run, target),
    catch: (error) => new FileAccessFailed({ path: target.source, detail: String(error) })
  })

  return yield* opened ? Effect.void : Effect.fail(new InvalidCommandArguments({ detail: "no such file in the review" }))
})

export const openOverviewOf = Effect.fnUntraced(function* (uri: vscode.Uri) {
  const overview = overviewOf(uri)

  if (overview === undefined) {
    return yield* new InvalidCommandArguments({ detail: "not a file of a review result" })
  }

  return yield* Effect.tryPromise({
    try: () => openOverview(overview),
    catch: (error) => new FileAccessFailed({ path: overview.toString(), detail: String(error) })
  })
})

export const openInWorkspace = Effect.fnUntraced(function* (store: RunStore, uri: vscode.Uri) {
  const run = yield* loadedRun(store, runSourceOf(uri) ?? "", uri.toString())

  const file = yield* Effect.fromNullishOr(workspaceFileOf(run, uri)).pipe(
    Effect.mapError(() => new NotInWorkspace({ file: baseName(uri.path) }))
  )

  const editor = vscode.window.activeTextEditor
  const line = editor?.document.uri.toString() === uri.toString() ? editor.selection.active.line : undefined

  return yield* Effect.tryPromise({
    try: () => openWorkspaceFile(file, line),
    catch: (error) => new FileAccessFailed({ path: file.uri.toString(), detail: String(error) })
  })
})
