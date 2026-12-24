import * as vscode from "vscode"
import { Effect } from "effect"
import { createAnchor, type Anchor } from "../../../core/anchor.ts"
import { fixAnchorWith } from "../../../core/fix.ts"
import { workspaceFileOf } from "../../../core/replies.ts"
import { lineSpan, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import { readCurrentFile } from "../../../services/result-file.ts"
import { inFolder } from "../workspace.ts"

export type Anchors = ReadonlyMap<string, Anchor>

const unknown = (): Effect.Effect<Anchors> => Effect.succeed(new Map())

export const workspaceFileAt = (run: ReviewRun, artifact: number | null): string | undefined => {
  if (artifact === null) return undefined

  const path = run.artifacts[artifact]?.path

  return path === undefined ? undefined : workspaceFileOf(run, path)
}

export const workspaceUriOf = (folder: string | undefined, run: ReviewRun, artifact: number | null): string | undefined => {
  if (folder === undefined) return undefined

  const file = workspaceFileAt(run, artifact)

  return file === undefined ? undefined : vscode.Uri.joinPath(vscode.Uri.parse(folder), file).toString()
}

export const anchorsOf = (folder: string | undefined, run: ReviewRun, artifact: number | null): Effect.Effect<Anchors> => {
  const file = workspaceFileAt(run, artifact)

  if (folder === undefined || file === undefined) return unknown()

  return inFolder(folder)(readCurrentFile(file)).pipe(
    Effect.map((current): Anchors => {
      const matcher = createAnchor(artifactContents(run, artifact), current)

      return new Map(
        run.findings
          .filter((finding) => finding.artifactIndex === artifact)
          .map((finding) => [finding.guid, fixAnchorWith(matcher, lineSpan(finding.region), finding.fix)])
      )
    }),
    Effect.catchTags({ NoWorkspaceFolder: unknown, FileAccessFailed: unknown })
  )
}
