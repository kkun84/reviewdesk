import * as vscode from "vscode"
import { RESULT_EXTENSION } from "../../../core/review-run.ts"
import { historyFolderOf } from "../settings.ts"
import { workspaceFolders } from "../workspace.ts"

const RELOAD_DELAY_MS = 300

const IGNORE_CHANGE_EVENTS = true

const watchFolder = (folder: vscode.WorkspaceFolder, onChange: () => void): vscode.Disposable => {
  const segments = historyFolderOf(folder).split("/")
  const root = vscode.Uri.joinPath(folder.uri, ...segments)
  const results = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(root, `*${RESULT_EXTENSION}`))

  const siblings = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(vscode.Uri.joinPath(folder.uri, ...segments.slice(0, -1)), "*"),
    false,
    IGNORE_CHANGE_EVENTS,
    false
  )

  const onRootChange = (uri: vscode.Uri): void => {
    if (uri.path === root.path) {
      onChange()
    }
  }

  return vscode.Disposable.from(
    results,
    results.onDidCreate(onChange),
    results.onDidChange(onChange),
    results.onDidDelete(onChange),
    siblings,
    siblings.onDidCreate(onRootChange),
    siblings.onDidDelete(onRootChange)
  )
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
