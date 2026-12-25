import * as vscode from "vscode"
import { Effect, Queue } from "effect"
import { baseName } from "../../../core/paths.ts"
import { RESULT_EXTENSIONS } from "../../../core/review-run.ts"
import { handleChanges, type Changes } from "../../../services/changes.ts"
import { historyFolderOf } from "../settings.ts"
import { uriKey } from "../uri-key.ts"
import { workspaceFolders } from "../workspace.ts"

type Handle<R> = (changes: Changes) => Effect.Effect<void, never, R>

type Push = (...uris: ReadonlyArray<vscode.Uri>) => void

const watch = <R>(subscribe: (push: Push) => vscode.Disposable, handle: Handle<R>): Effect.Effect<never, never, R> =>
  Effect.gen(function* () {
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
  }).pipe(Effect.scoped)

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

export const watchHistory = <R>(reload: Handle<R>): Effect.Effect<never, never, R> => watch(watchHistoryFolders, reload)

export const watchWorkspaceFiles = <R>(handle: Handle<R>): Effect.Effect<never, never, R> =>
  watch((push) => watchPattern("**/*", push), handle)

export const watchResultFile = <R>(uri: vscode.Uri, reload: Effect.Effect<void, never, R>): Effect.Effect<never, never, R> =>
  watch(
    (push) => watchPattern(new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), baseName(uri.path)), push),
    () => reload
  )
