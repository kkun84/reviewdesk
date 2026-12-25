import * as vscode from "vscode"
import { Effect } from "effect"
import { workspaceFileOf } from "../../../core/document-ref.ts"
import type { Finding } from "../../../core/review-run.ts"
import { NotInWorkspace } from "../command-errors.ts"
import type { FindingTarget } from "./finding-thread.ts"

interface FindingPlace {
  readonly finding: Finding
  readonly folder: string
  readonly file: string
  readonly uri: vscode.Uri
  readonly snapshot: string
}

export const findingPlace = ({ folder, guid, run, source }: FindingTarget): Effect.Effect<FindingPlace, NotInWorkspace> => {
  const finding = run.findings.find((candidate) => candidate.guid === guid)
  const file = finding === undefined ? undefined : workspaceFileOf(run, finding.document.current.path)

  return folder === undefined || finding === undefined || file === undefined
    ? Effect.fail(new NotInWorkspace({ file: file ?? source }))
    : Effect.succeed({
        finding,
        folder,
        file,
        uri: vscode.Uri.joinPath(vscode.Uri.parse(folder), file),
        snapshot: finding.document.current.contents
      })
}
