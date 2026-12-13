import * as vscode from "vscode"
import type { ReviewRun } from "../../../core/review-run.ts"
import { localTimeLabel, pairView } from "../../../core/run-view.ts"
import { artifactUri } from "./artifact-uri.ts"

interface OpenTarget {
  readonly folder: string
  readonly file: string
  readonly artifact?: number | undefined
  readonly pair?: number | undefined
}

const uriOf = (target: OpenTarget, artifact: number | null, displayPath: string): vscode.Uri =>
  artifactUri({ folder: target.folder, file: target.file, artifact }, displayPath)

const openArtifact = async (run: ReviewRun, target: OpenTarget, at: number): Promise<boolean> => {
  const artifact = run.artifacts[at]

  if (artifact === undefined) {
    return false
  }

  await vscode.window.showTextDocument(uriOf(target, at, artifact.path), { preview: true })

  return true
}

const openPair = async (run: ReviewRun, target: OpenTarget, at: number): Promise<boolean> => {
  const pair = run.kind === "diff" ? run.diff.pairs[at] : undefined

  if (pair === undefined) {
    return false
  }

  const { path, before, after } = pairView(run, pair)
  await vscode.commands.executeCommand(
    "vscode.diff",
    uriOf(target, before.artifact, before.path),
    uriOf(target, after.artifact, after.path),
    vscode.l10n.t("{0} (review {1})", path, localTimeLabel(new Date(run.startTime))),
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
