import * as vscode from "vscode"
import { Effect } from "effect"
import { currentReplacement, offsetsOf } from "../../../core/fix.ts"
import { FileAccessFailed, FixOutdated, InvalidCommandArguments } from "../../../services/errors.ts"
import { currentPlace, fixPlace } from "./anchors.ts"
import type { FindingTarget } from "./finding-thread.ts"
import { openCriterion } from "./open.ts"

export const openCurrent = Effect.fnUntraced(function* (target: FindingTarget) {
  const place = yield* currentPlace(target)

  if (place === undefined) {
    return yield* new InvalidCommandArguments({ command: "reviewdesk.openCurrent", detail: "the file is not in the workspace" })
  }

  return yield* Effect.promise(async () => {
    await vscode.window.showTextDocument(place.uri, { selection: new vscode.Range(place.line, 0, place.line, 0) })
  })
})

export const applyFix = Effect.fnUntraced(function* (target: FindingTarget) {
  const place = fixPlace(target)

  if (place === undefined) {
    return yield* new InvalidCommandArguments({
      command: "reviewdesk.applyFix",
      detail: "the finding has no suggested change in the workspace"
    })
  }

  const document = yield* Effect.promise(() => Promise.resolve(vscode.workspace.openTextDocument(place.uri)))
  const text = document.getText()
  const replacement = currentReplacement(place.snapshot, place.span, place.fix, text)
  const offsets = replacement === undefined ? undefined : offsetsOf(text, replacement.deletedRegion)

  if (replacement === undefined || offsets === undefined) {
    return yield* new FixOutdated({ file: place.file })
  }

  const start = document.positionAt(offsets.start)
  const edit = new vscode.WorkspaceEdit()
  edit.replace(place.uri, new vscode.Range(start, document.positionAt(offsets.end)), replacement.insertedContent)

  return yield* Effect.promise(async () => {
    await vscode.workspace.applyEdit(edit)
    await vscode.window.showTextDocument(document, {
      selection: new vscode.Range(start, document.positionAt(offsets.start + replacement.insertedContent.length))
    })
  })
})

export const showCriterion = Effect.fnUntraced(function* ({ run, guid, source }: FindingTarget) {
  const ruleId = run.findings.find((finding) => finding.guid === guid)?.ruleId

  const opened = yield* Effect.tryPromise({
    try: async () => ruleId !== undefined && (await openCriterion(source, run, ruleId, vscode.ViewColumn.Beside)),
    catch: (error) => new FileAccessFailed({ path: source, detail: String(error) })
  })

  return yield* opened
    ? Effect.void
    : Effect.fail(new InvalidCommandArguments({ command: "reviewdesk.openCriterion", detail: "the finding has no criterion" }))
})
