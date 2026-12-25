import * as vscode from "vscode"
import { DOCUMENT_SCHEME, resolveLocation } from "../../../core/document-ref.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { placeFindings, type PlacedFinding } from "../../../core/run-view.ts"
import { isChanged, type Changes } from "../../../services/changes.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { uriKey } from "../uri-key.ts"
import { folderKeyOf } from "../workspace.ts"
import { workspaceUriOf } from "./anchors.ts"
import { parseDocumentUri } from "./document-uri.ts"

export interface ReviewedFile {
  readonly run: ReviewRun
  readonly artifact: number | null
  readonly source: string
  readonly folder: string | undefined
}

export const isReviewed = ({ uri }: vscode.TextDocument): boolean => uri.scheme === DOCUMENT_SCHEME

export const reviewedUris = (): ReadonlyArray<vscode.Uri> =>
  vscode.workspace.textDocuments.filter((document) => isReviewed(document)).map(({ uri }) => uri)

export const reviewedFileAt = (store: RunStore, uri: vscode.Uri): ReviewedFile | undefined => {
  const ref = parseDocumentUri(uri)
  const run = ref?.kind === "file" ? store.run(ref.source) : undefined

  if (ref?.kind !== "file" || run === undefined) return undefined

  const artifact = resolveLocation(run, ref)

  return artifact === undefined ? undefined : { run, artifact, source: ref.source, folder: folderKeyOf(ref.source) }
}

export const placedIn = ({ run, artifact }: ReviewedFile): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

export const isCurrentFileChanged = ({ folder, run, artifact }: ReviewedFile, changes: Changes): boolean => {
  const current = workspaceUriOf(folder, run, artifact)

  return current !== undefined && isChanged(uriKey(vscode.Uri.parse(current)), changes)
}
