import * as vscode from "vscode"
import { Effect } from "effect"
import { beforeLocation, currentLocation } from "../../../core/document-ref.ts"
import { localTimeLabel } from "../../../core/local-time.ts"
import { baseName } from "../../../core/paths.ts"
import { documentsOf, type ReviewedDocument, type ReviewRun } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { fileUri } from "./document-uri.ts"
import { lineStart, openWith, shownRun, type Opening, type SnapshotTarget } from "./open.ts"

const showOptions = (line: number | undefined): vscode.TextDocumentShowOptions =>
  line === undefined ? { preview: true } : { preview: true, selection: lineStart(Math.max(0, line - 1)) }

const reviewLabel = (run: ReviewRun, path: string): string =>
  vscode.l10n.t("{0} (review {1})", baseName(path), localTimeLabel(new Date(run.startTime)))

const openingOf = (run: ReviewRun, document: ReviewedDocument, { source, path, line }: SnapshotTarget): Opening => {
  const current = fileUri(source, currentLocation(run, document))
  const label = reviewLabel(run, path)

  return document.kind === "single"
    ? () => vscode.commands.executeCommand("vscode.open", current, showOptions(line), label)
    : () => vscode.commands.executeCommand("vscode.diff", fileUri(source, beforeLocation(document)), current, label, showOptions(line))
}

export const snapshotOpener = (store: RunStore, foldOpened: Effect.Effect<void>) =>
  Effect.fn("openSnapshot")(function* (target: SnapshotTarget) {
    const run = yield* shownRun(store, target.source)
    const document = documentsOf(run).get(target.path)
    yield* openWith(target.source, document === undefined ? undefined : openingOf(run, document, target))

    if (document?.kind === "single") yield* foldOpened
  })
