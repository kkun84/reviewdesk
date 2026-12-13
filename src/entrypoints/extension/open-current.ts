import * as vscode from "vscode"
import { Effect, Schema } from "effect"
import { currentPlace, type CurrentPlace } from "../../layers/vscode/viewer/anchors.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { InvalidCommandArguments } from "../../services/errors.ts"
import { defineCommand, type Command } from "./commands.ts"

const ID = "swarmReview.openCurrent"

const show = (place: CurrentPlace): Effect.Effect<void> =>
  Effect.promise(async () => {
    await vscode.window.showTextDocument(place.uri, { selection: new vscode.Range(place.line, 0, place.line, 0) })
  })

export const openCurrent = (comments: FindingComments): Command =>
  defineCommand(ID, Schema.Unknown, (thread) =>
    Effect.gen(function* () {
      const target = yield* Effect.fromNullishOr([...comments.targets].find(([known]) => known === thread)?.[1]).pipe(
        Effect.mapError(() => new InvalidCommandArguments({ command: ID, detail: "not a finding thread" }))
      )

      const place = yield* Effect.fromNullishOr(yield* currentPlace(target)).pipe(
        Effect.mapError(() => new InvalidCommandArguments({ command: ID, detail: "the file is not in the workspace" }))
      )

      return yield* show(place)
    })
  )
