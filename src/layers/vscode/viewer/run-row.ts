import * as vscode from "vscode"
import { requiresAction, type ReviewRun } from "../../../core/review-run.ts"
import { fileDescription, filesWithFindings, subjectLabel } from "../../../core/run-view.ts"
import type { FolderRef, HistoryRun } from "../../../services/run-store.ts"
import { findingsInFilesLabel, needActionLabel } from "./counts.ts"
import { startLabel } from "./run-overview.ts"

interface FileTarget {
  readonly source: string
  readonly artifact?: number
  readonly pair?: number
}

export interface FileView {
  readonly target: FileTarget
  readonly description: string
}

interface FileEntry {
  readonly path: string
  readonly value: FileView
}

export type RunStatus = "invalid" | "stopped" | "needs-action" | "done"

export interface RunView {
  readonly kind: "run"
  readonly source: string
  readonly folder: FolderRef
  readonly id: string
  readonly file: string
  readonly label: string
  readonly status: RunStatus
  readonly description: string
  readonly files: ReadonlyArray<FileEntry>
}

const fileEntries = (source: string, run: ReviewRun): ReadonlyArray<FileEntry> =>
  filesWithFindings(run).map((reviewed) => ({
    path: reviewed.path,
    value: {
      target: {
        source,
        ...(reviewed.artifact === undefined ? {} : { artifact: reviewed.artifact }),
        ...(reviewed.pair === undefined ? {} : { pair: reviewed.pair })
      },
      description: fileDescription(reviewed)
    }
  }))

const runDescription = (run: ReviewRun, files: number): string =>
  [
    ...(run.successful ? [] : [vscode.l10n.t("Stopped")]),
    ...(run.findings.length === 0
      ? [vscode.l10n.t("No findings"), subjectLabel(run)]
      : [needActionLabel(run), subjectLabel(run), findingsInFilesLabel(run.findings.length, files)])
  ].join(" · ")

const runStatus = (run: ReviewRun): RunStatus => {
  if (!run.successful) return "stopped"

  return run.findings.some(requiresAction) ? "needs-action" : "done"
}

export const runView = (folder: FolderRef, entry: HistoryRun): RunView => {
  const { source } = entry
  const shared = { kind: "run", source, folder, id: entry.id, file: entry.file, label: startLabel(entry) } as const

  if (entry.status === "invalid") return { ...shared, status: "invalid", description: vscode.l10n.t("Could not load"), files: [] }

  const files = fileEntries(source, entry.run)

  return { ...shared, status: runStatus(entry.run), description: runDescription(entry.run, files.length), files }
}
