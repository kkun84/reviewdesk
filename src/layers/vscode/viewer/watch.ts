import * as vscode from "vscode"
import { Effect, Queue } from "effect"
import { baseName } from "../../../core/paths.ts"
import { RESULT_EXTENSIONS } from "../../../core/review-run.ts"
import { handleChanges, type Changes } from "../../../services/changes.ts"
import { historyFolderOf } from "../settings.ts"
import { uriKey } from "../uri-key.ts"
import { workspaceFolders } from "../workspace.ts"

type Handle = (changes: Changes) => Effect.Effect<void>

type Push = (...uris: ReadonlyArray<vscode.Uri>) => void

const watch = (subscribe: (push: Push) => vscode.Disposable, handle: Handle): vscode.Disposable => {
  const watching = Effect.gen(function* () {
    const queue = yield* Queue.unbounded<Changes>()

    yield* Effect.acquireRelease(
      Effect.sync(() =>
        subscribe((...uris) => {
          Queue.offerUnsafe(queue, new Set(uris.map((uri) => uriKey(uri))))
        })
      ),
      (subscription) =>
        Effect.sync(() => {
          subscription.dispose()
        })
    )

    return yield* handleChanges(queue, handle)
  })

  const fiber = Effect.runFork(Effect.scoped(watching))

  return new vscode.Disposable(() => {
    fiber.interruptUnsafe()
  })
}

const watchPattern = (pattern: vscode.GlobPattern, push: Push): vscode.Disposable => {
  const watcher = vscode.workspace.createFileSystemWatcher(pattern)

  const changed = (uri: vscode.Uri): void => {
    push(uri)
  }

  return vscode.Disposable.from(watcher, watcher.onDidCreate(changed), watcher.onDidChange(changed), watcher.onDidDelete(changed))
}

const watchHistoryFolder = (folder: vscode.WorkspaceFolder, push: Push): vscode.Disposable => {
  const history = historyFolderOf(folder)
  const watched = [history, ...RESULT_EXTENSIONS.map((extension) => `${history}/*${extension}`)]

  return watchPattern(new vscode.RelativePattern(folder, `{${watched.join(",")}}`), push)
}

const watchHistoryFolders = (push: Push): vscode.Disposable => {
  let watchers = vscode.Disposable.from()

  const restart = (): void => {
    watchers.dispose()
    watchers = vscode.Disposable.from(...workspaceFolders().map((folder) => watchHistoryFolder(folder, push)))
    push()
  }

  restart()

  return vscode.Disposable.from(
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("reviewdesk.historyFolder")) restart()
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(restart),
    new vscode.Disposable(() => {
      watchers.dispose()
    })
  )
}

export const watchHistory = (reload: Handle): vscode.Disposable => watch(watchHistoryFolders, reload)

export const watchWorkspaceFiles = (handle: Handle): vscode.Disposable => watch((push) => watchPattern("**/*", push), handle)

export const watchResultFile = (uri: vscode.Uri, reload: Effect.Effect<void>): vscode.Disposable =>
  watch(
    (push) => watchPattern(new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), baseName(uri.path)), push),
    () => reload
  )
