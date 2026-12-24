import * as vscode from "vscode"
import { Effect } from "effect"
import { artifactLocation, pairLocations } from "../../../core/document-ref.ts"
import { localTimeLabel } from "../../../core/local-time.ts"
import { baseName } from "../../../core/paths.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { fileUri } from "./document-uri.ts"
import { snapshotFolder } from "./fold-lines.ts"
import { lineStart, openWith, shownRun, type Opening, type SnapshotTarget } from "./open.ts"

const showOptions = (line: number | undefined): vscode.TextDocumentShowOptions =>
  line === undefined ? { preview: true } : { preview: true, selection: lineStart(Math.max(0, line - 1)) }

const reviewLabel = (run: ReviewRun, path: string): string =>
  vscode.l10n.t("{0} (review {1})", baseName(path), localTimeLabel(new Date(run.startTime)))

const artifactOpening = (run: ReviewRun, { source, line }: SnapshotTarget, at: number): Opening | undefined => {
  const location = artifactLocation(run, at)

  return location === undefined
    ? undefined
    : () => vscode.commands.executeCommand("vscode.open", fileUri(source, location), showOptions(line), reviewLabel(run, location.path))
}

const pairOpening = (run: ReviewRun, { source, line }: SnapshotTarget, at: number): Opening | undefined => {
  const pair = run.kind === "diff" ? run.diff.pairs[at] : undefined

  if (pair === undefined) return undefined

  const { before, after } = pairLocations(run, pair)

  return () =>
    vscode.commands.executeCommand(
      "vscode.diff",
      fileUri(source, before),
      fileUri(source, after),
      reviewLabel(run, after.path),
      showOptions(line)
    )
}

const openingOf = (run: ReviewRun, target: SnapshotTarget): Opening | undefined => {
  if (target.pair !== undefined) return pairOpening(run, target, target.pair)

  return target.artifact === undefined ? undefined : artifactOpening(run, target, target.artifact)
}

export const snapshotOpener = (store: RunStore) => {
  const foldOpened = snapshotFolder(store)

  return Effect.fn("openSnapshot")(function* (target: SnapshotTarget) {
    const run = yield* shownRun(store, target.source)
    yield* openWith(target.source, openingOf(run, target))

    if (target.pair === undefined) yield* Effect.promise(foldOpened)
  })
}
