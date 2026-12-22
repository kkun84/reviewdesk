import * as vscode from "vscode"
import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import { requiresAction, type ReviewRun } from "../../../core/review-run.ts"
import { fileDescription, filesWithFindings, subjectLabel, type FileFindings } from "../../../core/run-view.ts"
import { historyUpdate, type RunEntry } from "../../../services/history.ts"
import { historyFolderWarning } from "../settings.ts"
import { sourceOf, type FolderRef } from "../workspace.ts"
import { findingsInFilesLabel, needActionLabel } from "./counts.ts"
import type { FolderRuns, RunCache } from "./run-cache.ts"
import { startLabel } from "./run-overview.ts"

interface FileTarget {
  readonly source: string
  readonly artifact?: number
  readonly pair?: number
}

interface RunNode {
  readonly kind: "run"
  readonly folder: FolderRef
  entry: RunEntry
}

interface WorkspaceNode {
  readonly kind: "workspace"
  readonly folder: FolderRef
  readonly runs: ReadonlyArray<RunNode>
}

type HistoryNode =
  | WorkspaceNode
  | RunNode
  | { readonly kind: "folder"; readonly name: string; readonly children: ReadonlyArray<TreeNode<FileValue>> }
  | { readonly kind: "file"; readonly name: string; readonly value: FileValue }

interface FileValue {
  readonly target: FileTarget
  readonly file: FileFindings
}

const OPEN_COMMAND = "reviewdesk.open"
const OPEN_RUN_COMMAND = "reviewdesk.openRun"

const fileValues = (
  folder: FolderRef,
  file: string,
  run: ReviewRun
): ReadonlyArray<{ readonly path: string; readonly value: FileValue }> => {
  const source = sourceOf(folder.key, file)

  return filesWithFindings(run).map((reviewed) => ({
    path: reviewed.path,
    value: {
      target: {
        source,
        ...(reviewed.artifact === undefined ? {} : { artifact: reviewed.artifact }),
        ...(reviewed.pair === undefined ? {} : { pair: reviewed.pair })
      },
      file: reviewed
    }
  }))
}

const children = (nodes: ReadonlyArray<TreeNode<FileValue>>): ReadonlyArray<HistoryNode> =>
  nodes.map((node) =>
    node.kind === "folder"
      ? { kind: "folder", name: node.name, children: node.children }
      : { kind: "file", name: node.name, value: node.value }
  )

const runDescription = (run: ReviewRun): string =>
  [
    ...(run.successful ? [] : [vscode.l10n.t("Stopped")]),
    ...(run.findings.length === 0
      ? [vscode.l10n.t("No findings"), subjectLabel(run)]
      : [needActionLabel(run), subjectLabel(run), findingsInFilesLabel(run.findings.length, filesWithFindings(run).length)])
  ].join(" · ")

const runIcon = (run: ReviewRun): vscode.ThemeIcon => {
  if (!run.successful) return new vscode.ThemeIcon("warning", new vscode.ThemeColor("list.warningForeground"))

  return run.findings.some(requiresAction)
    ? new vscode.ThemeIcon("checklist")
    : new vscode.ThemeIcon("pass", new vscode.ThemeColor("testing.iconPassed"))
}

const runItem = (folder: FolderRef, entry: RunEntry): vscode.TreeItem => {
  const item = new vscode.TreeItem(startLabel(entry), vscode.TreeItemCollapsibleState.None)
  item.contextValue = "run"
  item.id = `${folder.key}#${entry.id}`
  item.command = {
    command: OPEN_RUN_COMMAND,
    title: vscode.l10n.t("Open Review Overview"),
    arguments: [{ folder: folder.key, file: entry.file }]
  }

  if (entry.status === "invalid") {
    item.description = vscode.l10n.t("Could not load")
    item.iconPath = new vscode.ThemeIcon("error", new vscode.ThemeColor("list.errorForeground"))

    return item
  }

  const { run } = entry
  item.description = runDescription(run)
  item.iconPath = runIcon(run)
  item.collapsibleState = run.findings.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None

  return item
}

const workspaceNodes = (groups: ReadonlyArray<FolderRuns>): ReadonlyArray<WorkspaceNode> =>
  groups.map(({ folder, runs }) => ({ kind: "workspace", folder, runs: runs.map((entry) => ({ kind: "run", folder, entry })) }))

const rootsOf = (workspaces: ReadonlyArray<WorkspaceNode>): ReadonlyArray<HistoryNode> => {
  const [only, ...rest] = workspaces

  return only !== undefined && rest.length === 0 ? only.runs : workspaces
}

const childrenOf = (node: HistoryNode): ReadonlyArray<HistoryNode> => {
  switch (node.kind) {
    case "workspace":
      return node.runs
    case "run":
      return node.entry.status === "complete" ? children(buildTree(fileValues(node.folder, node.entry.file, node.entry.run))) : []
    case "folder":
      return children(node.children)
    case "file":
      break
  }

  return []
}

const fileItem = (node: Extract<HistoryNode, { kind: "file" }>): vscode.TreeItem => {
  const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.None)
  item.iconPath = vscode.ThemeIcon.File
  item.resourceUri = vscode.Uri.from({ scheme: "untitled", path: node.name })
  item.description = fileDescription(node.value.file)
  item.command = { command: OPEN_COMMAND, title: vscode.l10n.t("Open"), arguments: [node.value.target] }

  return item
}

const treeItem = (node: HistoryNode): vscode.TreeItem => {
  switch (node.kind) {
    case "workspace": {
      const item = new vscode.TreeItem(node.folder.name, vscode.TreeItemCollapsibleState.Expanded)
      item.id = node.folder.key
      item.iconPath = new vscode.ThemeIcon("root-folder")

      return item
    }

    case "run":
      return runItem(node.folder, node.entry)
    case "folder": {
      const item = new vscode.TreeItem(node.name, vscode.TreeItemCollapsibleState.Expanded)
      item.iconPath = vscode.ThemeIcon.Folder

      return item
    }

    case "file":
      break
  }

  return fileItem(node)
}

const nodeKey = (folder: string, file: string): string => JSON.stringify([folder, file])

export const historyView = (cache: RunCache): vscode.Disposable => {
  const changed = new vscode.EventEmitter<Array<HistoryNode> | null>()
  let shown = cache.all
  let workspaces = workspaceNodes(shown)
  let nodes = new Map<string, RunNode>()

  const showList = (): void => {
    workspaces = workspaceNodes(cache.all)
    nodes = new Map(workspaces.flatMap(({ folder, runs }) => runs.map((node) => [nodeKey(folder.key, node.entry.file), node])))
    changed.fire(null)
  }

  const showRuns = (runs: ReadonlyArray<{ readonly folder: string; readonly entry: RunEntry }>): void => {
    const updated = runs.flatMap(({ folder, entry }) => {
      const node = nodes.get(nodeKey(folder, entry.file))

      if (node === undefined) return []

      node.entry = entry

      return [node]
    })

    if (updated.length > 0) changed.fire(updated)
  }

  const treeDataProvider: vscode.TreeDataProvider<HistoryNode> = {
    onDidChangeTreeData: changed.event,
    getChildren: (node) => [...(node === undefined ? rootsOf(workspaces) : childrenOf(node))],
    getTreeItem: treeItem
  }

  const view = vscode.window.createTreeView("reviewdesk.history", { treeDataProvider, showCollapseAll: true })

  const subscription = cache.onDidChange(() => {
    const update = historyUpdate(shown, cache.all)
    shown = cache.all
    view.message = historyFolderWarning()

    if (update.kind === "list") {
      showList()

      return
    }

    showRuns(update.runs)
  })

  return vscode.Disposable.from(view, subscription, changed)
}
