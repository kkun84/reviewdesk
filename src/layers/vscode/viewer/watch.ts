import * as vscode from "vscode"
import { baseName } from "../../../core/paths.ts"
import { RESULT_EXTENSIONS } from "../../../core/review-run.ts"
import { historyFolderOf } from "../settings.ts"
import { workspaceFolders } from "../workspace.ts"

const RELOAD_DELAY_MS = 3

const watchEvents = (pattern: vscode.GlobPattern, onChange: (uri: vscode.Uri) => void): vscode.Disposable => {
  const watcher = vscode.workspace.createFileSystemWatcher(pattern)

  return vscode.Disposable.from(watcher, watcher.onDidCreate(onChange), watcher.onDidChange(onChange), watcher.onDidDelete(onChange))
}

const watchFolder = (folder: vscode.WorkspaceFolder, onChange: (uri: vscode.Uri) => void): vscode.Disposable => {
  const history = historyFolderOf(folder)
  const watched = [history, ...RESULT_EXTENSIONS.map((extension) => `${history}/*${extension}`)]

  return watchEvents(new vscode.RelativePattern(folder, `{${watched.join(",")}}`), onChange)
}

interface DebouncedUris {
  readonly push: (uri: vscode.Uri) => void
  readonly clear: () => void
}

const debouncedUris = (flush: (uris: ReadonlySet<string>) => void): DebouncedUris => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = new Set<string>()

  return {
    push: (uri) => {
      pending.add(uri.toString())
      clearTimeout(timer)
      timer = setTimeout(() => {
        const batch = pending
        pending = new Set<string>()
        flush(batch)
      }, RELOAD_DELAY_MS)
    },
    clear: () => {
      clearTimeout(timer)
      pending.clear()
    }
  }
}

export const watchHistory = (reload: (changedUris: ReadonlySet<string>) => void): vscode.Disposable => {
  const batch = debouncedUris(reload)
  let watchers: ReadonlyArray<vscode.Disposable> = []

  const unwatch = (): void => {
    for (const watcher of watchers) watcher.dispose()
    watchers = []
  }

  const watch = (): void => {
    batch.clear()
    unwatch()
    watchers = workspaceFolders().map((folder) => watchFolder(folder, batch.push))
    reload(new Set())
  }

  watch()

  const subscriptions = [
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("reviewdesk.historyFolder")) {
        watch()
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(watch)
  ]

  return new vscode.Disposable(() => {
    batch.clear()
    unwatch()

    for (const subscription of subscriptions) subscription.dispose()
  })
}

const watchPattern = (pattern: vscode.GlobPattern, changed: (uris: ReadonlySet<string>) => void): vscode.Disposable => {
  const batch = debouncedUris(changed)

  return vscode.Disposable.from(watchEvents(pattern, batch.push), { dispose: batch.clear })
}

export const watchWorkspaceFiles = (changed: (uris: ReadonlySet<string>) => void): vscode.Disposable => watchPattern("**/*", changed)

export const watchResultFile = (uri: vscode.Uri, changed: () => void): vscode.Disposable =>
  watchPattern(new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), baseName(uri.path)), () => {
    changed()
  })
