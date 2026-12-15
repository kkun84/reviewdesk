import * as vscode from "vscode"
import { Effect, Schema } from "effect"
import { currentReplacement, offsetsOf } from "../../core/fix.ts"
import { currentPlace, fixPlace, type CurrentPlace, type FixPlace } from "../../layers/vscode/viewer/anchors.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { FindingTarget } from "../../layers/vscode/viewer/finding-thread.ts"
import { openCriterion } from "../../layers/vscode/viewer/open.ts"
import { FileAccessFailed, FixOutdated, InvalidCommandArguments, type CommandError } from "../../services/errors.ts"
import { defineCommand, type Command } from "./commands.ts"

const OPEN_CURRENT = "swarmReview.openCurrent"

const APPLY_FIX = "swarmReview.applyFix"

const OPEN_CRITERION = "swarmReview.openCriterion"

const show = (place: CurrentPlace): Effect.Effect<void> =>
  Effect.promise(async () => {
    await vscode.window.showTextDocument(place.uri, { selection: new vscode.Range(place.line, 0, place.line, 0) })
  })

const threadCommand = (
  id: string,
  comments: FindingComments,
  run: (target: FindingTarget) => Effect.Effect<unknown, CommandError>
): Command =>
  defineCommand(id, Schema.Unknown, (thread) =>
    Effect.fromNullishOr([...comments.targets].find(([known]) => known === thread)?.[1]).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command: id, detail: "not a finding thread" })),
      Effect.flatMap(run)
    )
  )

const openCurrent = (comments: FindingComments): Command =>
  threadCommand(OPEN_CURRENT, comments, (target) =>
    Effect.gen(function* () {
      const place = yield* Effect.fromNullishOr(yield* currentPlace(target)).pipe(
        Effect.mapError(() => new InvalidCommandArguments({ command: OPEN_CURRENT, detail: "the file is not in the workspace" }))
      )

      return yield* show(place)
    })
  )

const applyTo = (place: FixPlace) =>
  Effect.gen(function* () {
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

const applyFix = (comments: FindingComments): Command =>
  threadCommand(APPLY_FIX, comments, (target) =>
    Effect.gen(function* () {
      const place = yield* Effect.fromNullishOr(fixPlace(target)).pipe(
        Effect.mapError(
          () => new InvalidCommandArguments({ command: APPLY_FIX, detail: "the finding has no suggested change in the workspace" })
        )
      )

      return yield* applyTo(place)
    })
  )

const showCriterion = (comments: FindingComments): Command =>
  threadCommand(OPEN_CRITERION, comments, ({ run, guid, source }) => {
    const criterionId = run.findings.find((finding) => finding.guid === guid)?.criterionId

    return Effect.fromNullishOr(run.criteria.find((criterion) => criterion.id === criterionId)).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command: OPEN_CRITERION, detail: "the finding has no criterion" })),
      Effect.flatMap((criterion) =>
        Effect.tryPromise({
          try: () => openCriterion(source, criterion, vscode.ViewColumn.Beside),
          catch: (error) => new FileAccessFailed({ path: source, detail: String(error) })
        })
      )
    )
  })

export const threadCommands = (comments: FindingComments): ReadonlyArray<Command> => [
  openCurrent(comments),
  applyFix(comments),
  showCriterion(comments)
]
