import * as vscode from "vscode"
import { Equal } from "effect"
import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import { HistoryRows, type HistoryRow } from "../../../core/history-rows.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { RUN_ROW } from "../contribution-names.ts"
import { historyFolderWarning } from "../settings.ts"
import { overviewCommand, type CommandValidDuringReload } from "./open.ts"
import { runView, type FileView, type RunStatus, type RunView } from "./run-row.ts"

type HistoryNode =
  | HistoryRow<RunView>
  | { readonly kind: "folder"; readonly name: string; readonly children: ReadonlyArray<TreeNode<FileView>> }
  | { readonly kind: "file"; readonly name: string; readonly view: FileView }

const OPEN_COMMAND = "reviewdesk.open"

const fileNodes = (nodes: ReadonlyArray<TreeNode<FileView>>): ReadonlyArray<HistoryNode> =>
  nodes.map((node) =>
    node.kind === "folder"
      ? { kind: "folder", name: node.name, children: node.children }
      : { kind: "file", name: node.name, view: node.value }
  )

const runIcon = (status: RunStatus): vscode.ThemeIcon => {
  switch (status) {
    case "invalid":
      return new vscode.ThemeIcon("error", new vscode.ThemeColor("list.errorForeground"))
    case "stopped":
      return new vscode.ThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"))
    case "needs-action":
      return new vscode.ThemeIcon("checklist")
    case "done":
      break
  }

  return new vscode.ThemeIcon("pass", new vscode.ThemeColor("testing.iconPassed"))
}

class RunItem extends vscode.TreeItem {
  declare command?: CommandValidDuringReload
}

const runItem = (key: string, run: RunView): RunItem => {
  const item = new RunItem(
    run.label,
    run.files.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None
  )

  item.id = key
  item.contextValue = RUN_ROW
  item.description = run.description
  item.iconPath = runIcon(run.status)
  item.command = overviewCommand(vscode.Uri.parse(run.source))

  return item
}

const workspaceItem = (key: string, name: string): vscode.TreeItem => {
  const item = new vscode.TreeItem(name, vscode.TreeItemCollapsibleState.Expanded)
  item.id = key
  item.iconPath = new vscode.ThemeIcon("root-folder")

  return item
}

const folderItem = (name: string): vscode.TreeItem => {
  const item = new vscode.TreeItem(name, vscode.TreeItemCollapsibleState.Expanded)
  item.iconPath = vscode.ThemeIcon.Folder

  return item
}

const fileItem = (name: string, view: FileView): vscode.TreeItem => {
  const item = new vscode.TreeItem(name, vscode.TreeItemCollapsibleState.None)
  item.iconPath = vscode.ThemeIcon.File
  item.resourceUri = vscode.Uri.from({ scheme: "untitled", path: name })
  item.description = view.description
  item.command = { command: OPEN_COMMAND, title: vscode.l10n.t("Open"), arguments: [view.target] }

  return item
}

const treeItem = (node: HistoryNode): vscode.TreeItem => {
  switch (node.kind) {
    case "row":
      return node.value.kind === "run" ? runItem(node.key, node.value) : workspaceItem(node.key, node.value.name)
    case "folder":
      return folderItem(node.name)
    case "file":
      break
  }

  return fileItem(node.name, node.view)
}

const childNodes = (node: HistoryNode): ReadonlyArray<HistoryNode> => {
  switch (node.kind) {
    case "row":
      return node.value.kind === "run" ? fileNodes(buildTree(node.value.files)) : node.children
    case "folder":
      return fileNodes(node.children)
    case "file":
      break
  }

  return []
}

export const historyView = (store: RunStore): vscode.Disposable => {
  const rows = new HistoryRows<RunView>(Equal.equals)
  const changed = new vscode.EventEmitter<Array<HistoryNode> | undefined>()

  const treeDataProvider: vscode.TreeDataProvider<HistoryNode> = {
    onDidChangeTreeData: changed.event,
    getChildren: (node) => [...(node === undefined ? rows.top : childNodes(node))],
    getTreeItem: treeItem
  }

  const view = vscode.window.createTreeView("reviewdesk.history", { treeDataProvider, showCollapseAll: true })

  const subscription = store.onDidChange(() => {
    const stale = rows.update(
      store.history().map(({ folder, runs }) => ({ key: folder.key, name: folder.name, runs: runs.map((entry) => runView(folder, entry)) }))
    )

    changed.fire(stale === "all" ? undefined : [...stale])
    view.message = historyFolderWarning()
  })

  return vscode.Disposable.from(view, subscription, changed)
}
