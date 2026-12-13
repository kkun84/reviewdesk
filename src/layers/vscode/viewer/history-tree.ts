import * as vscode from "vscode"
import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import type { DiffState, ReviewRun } from "../../../core/review-run.ts"
import { runIdTime } from "../../../core/run-id.ts"
import { filesWithFindings, localTimeLabel } from "../../../core/run-view.ts"
import type { RunEntry } from "../../../services/history.ts"
import type { FolderRef } from "../workspace.ts"
import type { FolderRuns, RunCache } from "./run-cache.ts"

interface FileTarget {
  readonly folder: string
  readonly file: string
  readonly artifact?: number
  readonly pair?: number
}

type HistoryNode =
  | { readonly kind: "workspace"; readonly group: FolderRuns }
  | { readonly kind: "run"; readonly folder: FolderRef; readonly entry: RunEntry }
  | { readonly kind: "folder"; readonly name: string; readonly children: ReadonlyArray<TreeNode<FileValue>> }
  | { readonly kind: "file"; readonly name: string; readonly value: FileValue }

interface FileValue {
  readonly target: FileTarget
  readonly findingCount: number
  readonly from: string | undefined
}

const OPEN_COMMAND = "swarmReview.open"

const fileValues = (folder: FolderRef, file: string, run: ReviewRun): ReadonlyArray<{ readonly path: string; readonly value: FileValue }> =>
  filesWithFindings(run).map((reviewed) => ({
    path: reviewed.path,
    value: {
      target: {
        folder: folder.key,
        file,
        ...(reviewed.artifact === undefined ? {} : { artifact: reviewed.artifact }),
        ...(reviewed.pair === undefined ? {} : { pair: reviewed.pair })
      },
      findingCount: reviewed.findings.length,
      from: reviewed.from
    }
  }))

const children = (nodes: ReadonlyArray<TreeNode<FileValue>>): ReadonlyArray<HistoryNode> =>
  nodes.map((node) =>
    node.kind === "folder"
      ? { kind: "folder", name: node.name, children: node.children }
      : { kind: "file", name: node.name, value: node.value }
  )

const kindLabel = (run: ReviewRun): string => ({ paths: vscode.l10n.t("Files"), diff: vscode.l10n.t("Diff") })[run.kind]

const pathLabel = (path: string): string => (path === "" ? "." : path)

const stateLabel = (state: DiffState): string => state.label ?? state.revision?.revisionId ?? pathLabel(state.workingTree ?? "")

const subjectLabel = (run: ReviewRun): string =>
  run.kind === "diff"
    ? `${stateLabel(run.diff.before)} → ${stateLabel(run.diff.after)}`
    : run.targets.map((target) => pathLabel(target.path)).join(", ")

const fileDescription = (value: FileValue): string =>
  [String(value.findingCount), ...(value.from === undefined ? [] : [`← ${value.from}`])].join(" · ")

const startLabel = (entry: RunEntry): string => {
  const time = entry.status === "complete" ? new Date(entry.run.startTime) : runIdTime(entry.id)

  return time === undefined || Number.isNaN(time.getTime()) ? entry.id : localTimeLabel(time)
}

const runTooltip = (run: ReviewRun): vscode.MarkdownString => {
  const tooltip = new vscode.MarkdownString()
  tooltip.appendMarkdown("**")
  tooltip.appendText(subjectLabel(run))
  tooltip.appendMarkdown("**\n\n")

  for (const criterion of run.criteria) {
    tooltip.appendMarkdown("- ")
    tooltip.appendText(criterion.shortDescription)

    if (!criterion.completed) {
      tooltip.appendMarkdown(" ")
      tooltip.appendText(vscode.l10n.t("(not finished)"))
    }

    tooltip.appendMarkdown("\n")
  }

  return tooltip
}

const runItem = (folder: FolderRef, entry: RunEntry): vscode.TreeItem => {
  const item = new vscode.TreeItem(startLabel(entry), vscode.TreeItemCollapsibleState.None)
  item.contextValue = "run"
  item.id = `${folder.key}#${entry.file}`

  if (entry.status === "invalid") {
    item.description = vscode.l10n.t("Could not load")
    item.tooltip = entry.reason
    item.iconPath = new vscode.ThemeIcon("error")

    return item
  }

  const { run } = entry
  const files = filesWithFindings(run).length
  item.description = `${kindLabel(run)} · ${vscode.l10n.t("{0} findings / {1} files", run.findings.length, files)}${
    run.successful ? "" : ` · ${vscode.l10n.t("Stopped")}`
  }`
  item.tooltip = runTooltip(run)
  item.iconPath = new vscode.ThemeIcon(run.successful ? "checklist" : "warning")
  item.collapsibleState = run.findings.length > 0 ? vscode.TreeItemCollapsibleState.Collapsed : vscode.TreeItemCollapsibleState.None

  return item
}

const runNodes = (group: FolderRuns): ReadonlyArray<HistoryNode> =>
  group.runs.map((entry) => ({ kind: "run", folder: group.folder, entry }))

const childrenOf = (cache: RunCache, node: HistoryNode | undefined): ReadonlyArray<HistoryNode> => {
  if (node === undefined) {
    const [only, ...rest] = cache.all

    return only !== undefined && rest.length === 0 ? runNodes(only) : cache.all.map((group) => ({ kind: "workspace", group }))
  }

  switch (node.kind) {
    case "workspace":
      return runNodes(node.group)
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
  item.description = fileDescription(node.value)
  item.command = { command: OPEN_COMMAND, title: vscode.l10n.t("Open"), arguments: [node.value.target] }

  return item
}

const treeItem = (node: HistoryNode): vscode.TreeItem => {
  switch (node.kind) {
    case "workspace": {
      const item = new vscode.TreeItem(node.group.folder.name, vscode.TreeItemCollapsibleState.Expanded)
      item.id = node.group.folder.key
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

export const historyView = (cache: RunCache): vscode.Disposable => {
  const changed = new vscode.EventEmitter<void>()

  const subscription = cache.onDidChange(() => {
    changed.fire()
  })

  const treeDataProvider: vscode.TreeDataProvider<HistoryNode> = {
    onDidChangeTreeData: changed.event,
    getChildren: (node) => [...childrenOf(cache, node)],
    getTreeItem: treeItem
  }

  return vscode.Disposable.from(
    vscode.window.createTreeView("swarmReview.history", { treeDataProvider, showCollapseAll: true }),
    subscription,
    changed
  )
}
