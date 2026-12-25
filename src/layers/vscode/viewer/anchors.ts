import * as vscode from "vscode"
import { Effect } from "effect"
import { createAnchor, type Anchor } from "../../../core/anchor.ts"
import { workspaceFileOf } from "../../../core/document-ref.ts"
import { fixAnchorWith } from "../../../core/fix.ts"
import { lineSpan, type ReviewedDocument, type ReviewRun } from "../../../core/review-run.ts"
import { findingsIn } from "../../../core/run-view.ts"
import { readCurrentFile } from "../../../services/result-file.ts"
import { inFolder } from "../workspace.ts"

export type Anchors = ReadonlyMap<string, Anchor>

const unknown = (): Effect.Effect<Anchors> => Effect.succeed(new Map())

export const workspaceUriOf = (folder: string | undefined, run: ReviewRun, { current }: ReviewedDocument): string | undefined => {
  const file = workspaceFileOf(run, current.path)

  return folder === undefined || file === undefined ? undefined : vscode.Uri.joinPath(vscode.Uri.parse(folder), file).toString()
}

export const anchorsOf = (folder: string | undefined, run: ReviewRun, document: ReviewedDocument): Effect.Effect<Anchors> => {
  const file = workspaceFileOf(run, document.current.path)

  if (folder === undefined || file === undefined) return unknown()

  return inFolder(folder)(readCurrentFile(file)).pipe(
    Effect.map((current): Anchors => {
      const matcher = createAnchor(document.current.contents, current)

      return new Map(
        findingsIn(run, document).map((finding) => [finding.guid, fixAnchorWith(matcher, lineSpan(finding.region), finding.fix)])
      )
    }),
    Effect.catchTags({ NoWorkspaceFolder: unknown, FileAccessFailed: unknown })
  )
}
