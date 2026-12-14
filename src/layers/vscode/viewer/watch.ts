import * as vscode from "vscode"
import { affectsRunList } from "../../../core/run-view.ts"
import { historyFolderOf } from "../settings.ts"
import { workspaceFolders } from "../workspace.ts"

const RELOAD_DELAY_MS = 300

const pathInHistory = (history: string, uri: vscode.Uri): string | undefined => {
  const relative = vscode.workspace.asRelativePath(uri, false)

  if (relative === history) {
    return ""
  }

  return relative.startsWith(`${history}/`) ? relative.slice(history.length + 1) : undefined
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
    watchers = workspaceFolders().map((folder) => {
      const history = historyFolderOf(folder)
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(folder, `${history}/**`))

      const onChange = (uri: vscode.Uri): void => {
        const path = pathInHistory(history, uri)

        if (path !== undefined && affectsRunList(path)) {
          schedule()
        }
      }

      return vscode.Disposable.from(watcher, watcher.onDidCreate(onChange), watcher.onDidChange(onChange), watcher.onDidDelete(onChange))
    })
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

export const watchWorkspaceFiles = (changed: () => void): vscode.Disposable => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const watcher = vscode.workspace.createFileSystemWatcher("**/*")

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
