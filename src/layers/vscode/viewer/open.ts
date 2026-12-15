import * as vscode from "vscode"
import type { ReviewRun } from "../../../core/review-run.ts"
import { localTimeLabel } from "../../../core/local-time.ts"
import type { RunEntry } from "../../../services/history.ts"
import { artifactLocation, fileUri, overviewUri, pairLocations, type RunRef } from "./document-uri.ts"
import { overviewTitle } from "./run-overview.ts"

interface OpenTarget extends RunRef {
  readonly artifact?: number | undefined
  readonly pair?: number | undefined
}

const openArtifact = async (run: ReviewRun, target: OpenTarget, at: number): Promise<boolean> => {
  const location = artifactLocation(run, at)

  if (location === undefined) {
    return false
  }

  await vscode.window.showTextDocument(fileUri(target, location), { preview: true })

  return true
}

const openPair = async (run: ReviewRun, target: OpenTarget, at: number): Promise<boolean> => {
  const pair = run.kind === "diff" ? run.diff.pairs[at] : undefined

  if (pair === undefined) {
    return false
  }

  const { before, after } = pairLocations(run, pair)
  await vscode.commands.executeCommand(
    "vscode.diff",
    fileUri(target, before),
    fileUri(target, after),
    vscode.l10n.t("{0} (review {1})", after.path, localTimeLabel(new Date(run.startTime))),
    { preview: true }
  )

  return true
}

export const openTarget = (run: ReviewRun, target: OpenTarget): Promise<boolean> => {
  if (target.pair === undefined) {
    return target.artifact === undefined ? Promise.resolve(false) : openArtifact(run, target, target.artifact)
  }

  return openPair(run, target, target.pair)
}

export const openOverview = async (run: RunRef, entry: RunEntry): Promise<void> => {
  await vscode.commands.executeCommand("markdown.showPreview", overviewUri(run, overviewTitle(entry)), undefined, { locked: true })
}
