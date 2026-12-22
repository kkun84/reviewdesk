import * as vscode from "vscode"
import { Effect } from "effect"
import { FileAccessFailed } from "../../services/errors.ts"

const INITIALIZED_KEY = "commentStyleInitialized"

const STYLE_SETTING = "comments.thread.experimental.style"

const isRegisteredAndUnset = (): boolean => {
  const style = vscode.workspace.getConfiguration().inspect(STYLE_SETTING)

  return (
    style?.defaultValue !== undefined &&
    style.globalValue === undefined &&
    style.workspaceValue === undefined &&
    style.workspaceFolderValue === undefined
  )
}

const writeFloating = Effect.tryPromise({
  try: () => Promise.resolve(vscode.workspace.getConfiguration().update(STYLE_SETTING, "floating", vscode.ConfigurationTarget.Global)),
  catch: (error) => new FileAccessFailed({ path: "settings.json", detail: String(error) })
})

export const initializeCommentStyle = Effect.fn("initializeCommentStyle")(function* (state: vscode.Memento) {
  if (state.get(INITIALIZED_KEY) === true) {
    return
  }

  yield* (isRegisteredAndUnset() ? writeFloating : Effect.void).pipe(
    Effect.ensuring(Effect.promise(() => Promise.resolve(state.update(INITIALIZED_KEY, true))))
  )
})
