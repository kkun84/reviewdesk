import * as vscode from "vscode"
import { Effect } from "effect"
import { currentReplacement, offsetsOf } from "../../../core/fix.ts"
import { lineSpan } from "../../../core/review-run.ts"
import { FixOutdated, InvalidCommandArguments } from "../command-errors.ts"
import { findingPlace } from "./finding-place.ts"
import type { FindingTarget } from "./finding-thread.ts"
import { attemptOpen } from "./open.ts"

export const applyFix = Effect.fn("applyFix")(function* (target: FindingTarget) {
  const { finding, file, uri, snapshot } = yield* findingPlace(target)

  if (finding.fix === undefined) return yield* new InvalidCommandArguments({ detail: "the finding has no suggested change" })

  const document = yield* attemptOpen(file, () => vscode.workspace.openTextDocument(uri))
  const text = document.getText()
  const replacement = currentReplacement(snapshot, lineSpan(finding.region), finding.fix, text)
  const offsets = replacement === undefined ? undefined : offsetsOf(text, replacement.deletedRegion)

  if (replacement === undefined || offsets === undefined) return yield* new FixOutdated({ file })

  const start = document.positionAt(offsets.start)
  const edit = new vscode.WorkspaceEdit()
  edit.replace(uri, new vscode.Range(start, document.positionAt(offsets.end)), replacement.insertedContent)

  if (!(yield* attemptOpen(file, () => vscode.workspace.applyEdit(edit)))) return yield* new FixOutdated({ file })

  const end = document.positionAt(offsets.start + replacement.insertedContent.length)

  return yield* attemptOpen(file, () => vscode.window.showTextDocument(document, { selection: new vscode.Range(start, end) }))
})
