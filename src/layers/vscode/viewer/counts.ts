import * as vscode from "vscode"
import { openCount } from "../../../core/replies.ts"
import type { Level, ReviewRun } from "../../../core/review-run.ts"

const findingsLabel = (count: number): string => (count === 1 ? vscode.l10n.t("{0} finding", count) : vscode.l10n.t("{0} findings", count))

export const filesLabel = (count: number): string => (count === 1 ? vscode.l10n.t("{0} file", count) : vscode.l10n.t("{0} files", count))

export const findingsInFilesLabel = (findings: number, files: number): string =>
  vscode.l10n.t("{0} in {1}", findingsLabel(findings), filesLabel(files))

export const needActionLabel = (run: ReviewRun): string => {
  const count = openCount(run)

  return count === 1 ? vscode.l10n.t("{0} needs action", count) : vscode.l10n.t("{0} need action", count)
}

const stillNeedActionLabel = (count: number): string => {
  if (count === 0) return vscode.l10n.t("No findings need action.")

  return count === 1 ? vscode.l10n.t("{0} finding still needs action.", count) : vscode.l10n.t("{0} findings still need action.", count)
}

export const importedRepliesLabel = (added: number, open: number): string => {
  const remaining = stillNeedActionLabel(open)

  if (added === 0) return vscode.l10n.t("No new replies to import. {0}", remaining)

  return added === 1
    ? vscode.l10n.t("Imported {0} reply. {1}", added, remaining)
    : vscode.l10n.t("Imported {0} replies. {1}", added, remaining)
}

export const levelsLabel = (levels: Readonly<Record<Level, number>>): string =>
  vscode.l10n.t(
    "{0}, {1}, {2}",
    levels.error === 1 ? vscode.l10n.t("{0} error", levels.error) : vscode.l10n.t("{0} errors", levels.error),
    levels.warning === 1 ? vscode.l10n.t("{0} warning", levels.warning) : vscode.l10n.t("{0} warnings", levels.warning),
    levels.note === 1 ? vscode.l10n.t("{0} note", levels.note) : vscode.l10n.t("{0} notes", levels.note)
  )
