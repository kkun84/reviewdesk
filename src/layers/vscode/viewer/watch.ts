import * as vscode from "vscode"
import { baseName } from "../../../core/paths.ts"
import { RESULT_EXTENSION } from "../../../core/review-run.ts"
import { historyFolderOf } from "../settings.ts"
import { workspaceFolders } from "../workspace.ts"

const RELOAD_DELAY_MS = 300

const watchFolder = (folder: vscode.WorkspaceFolder, onChange: () => void): vscode.Disposable => {
  const history = historyFolderOf(folder)

  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(folder, `{${history},${history}/*${RESULT_EXTENSION}}`)
  )

  return vscode.Disposable.from(watcher, watcher.onDidCreate(onChange), watcher.onDidChange(onChange), watcher.onDidDelete(onChange))
}

export const watchHistory = (reload: () => void): vscode.Disposable => {
  let timer: ReturnType<typeof setTimeout> | undefined
  let watchers: ReadonlyArray<vscode.Disposable> = []

  const schedule = (): void => {
    clearTimeout(timer)
    timer = setTimeout(reload, RELOAD_DELAY_MS)
  }

  const unwatch = (): void => {
    for (const watcher of watchers) watcher.dispose()
    watchers = []
  }

  const watch = (): void => {
    unwatch()
    watchers = workspaceFolders().map((folder) => watchFolder(folder, schedule))
    schedule()
  }

  watch()

  const subscriptions = [
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("swarmReview.historyFolder")) {
        watch()
      }
    }),
    vscode.workspace.onDidChangeWorkspaceFolders(watch)
  ]

  return new vscode.Disposable(() => {
    clearTimeout(timer)
    unwatch()

    for (const subscription of subscriptions) subscription.dispose()
  })
}

const watchPattern = (pattern: vscode.GlobPattern, changed: () => void): vscode.Disposable => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = vscode.workspace.createFileSystemWatcher(pattern)

  const schedule = (): void => {
    clearTimeout(timer)
    timer = setTimeout(changed, RELOAD_DELAY_MS)
  }

  return vscode.Disposable.from(watcher.onDidChange(schedule), watcher.onDidCreate(schedule), watcher.onDidDelete(schedule), watcher, {
    dispose: () => {
      clearTimeout(timer)
    }
  })
}

export const watchWorkspaceFiles = (changed: () => void): vscode.Disposable => watchPattern("**/*", changed)

export const watchResultFile = (uri: vscode.Uri, changed: () => void): vscode.Disposable =>
  watchPattern(new vscode.RelativePattern(vscode.Uri.joinPath(uri, ".."), baseName(uri.path)), changed)
