import * as vscode from "vscode"
import type { DiffPair, ReviewRun } from "../../../core/review-run.ts"
import { localTimeLabel } from "../../../core/run-view.ts"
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

const pathAt = (run: ReviewRun, index: number | null): string | undefined => (index === null ? undefined : run.artifacts[index]?.path)

const pairUris = (run: ReviewRun, target: OpenTarget, pair: DiffPair) => {
  const beforePath = pathAt(run, pair.before)
  const afterPath = pathAt(run, pair.after)
  const path = afterPath ?? beforePath ?? ""

  return {
    path,
    beforeUri: uriOf(target, pair.before, beforePath ?? path),
    afterUri: uriOf(target, pair.after, afterPath ?? path)
  }
}

const openPair = async (run: ReviewRun, target: OpenTarget, at: number): Promise<boolean> => {
  const pair = run.kind === "diff" ? run.diff.pairs[at] : undefined

  if (pair === undefined) {
    return false
  }

  const { path, beforeUri, afterUri } = pairUris(run, target, pair)
  await vscode.commands.executeCommand(
    "vscode.diff",
    beforeUri,
    afterUri,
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
