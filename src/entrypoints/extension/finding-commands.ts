import * as vscode from "vscode"
import { Effect, Schema } from "effect"
import type { FindingState } from "../../core/review-run.ts"
import { personAuthor } from "../../layers/vscode/author.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { inFolder } from "../../layers/vscode/workspace.ts"
import { InvalidCommandArguments, MissingReplyText } from "../../services/errors.ts"
import { importReplies, readResultText, replyToFinding } from "../../services/result-file.ts"
import { defineCommand, refresh, RunNodeArgs, type Command } from "./commands.ts"

const CommentReplyArgs = Schema.Struct({ thread: Schema.Unknown, text: Schema.String })

type CommentReply = typeof CommentReplyArgs.Type

const respond = (cache: RunCache, comments: FindingComments, id: string, { thread, text }: CommentReply, state?: FindingState) =>
  Effect.gen(function* () {
    const target = yield* Effect.fromNullishOr([...comments.targets].find(([known]) => known === thread)?.[1]).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command: id, detail: "not a finding thread" }))
    )

    if (text.trim() === "" && (state === undefined || state === "not_planned")) {
      return yield* new MissingReplyText({ notPlanned: state === "not_planned" })
    }

    yield* inFolder(target.folder)(
      replyToFinding({
        resultFile: target.file,
        guid: target.guid,
        author: personAuthor(),
        text: text.trim(),
        ...(state === undefined ? {} : { state })
      })
    )

    return yield* refresh(cache)
  })

const answer = (cache: RunCache, comments: FindingComments, id: string, state?: FindingState): Command =>
  defineCommand(id, CommentReplyArgs, (reply) => respond(cache, comments, id, reply, state))

const resolve = (cache: RunCache, comments: FindingComments, id: string, state: FindingState): Command =>
  defineCommand(id, Schema.Unknown, (thread) => respond(cache, comments, id, { thread, text: "" }, state))

const notify = (message: string): Effect.Effect<void> =>
  Effect.sync(() => {
    void vscode.window.showInformationMessage(message)
  })

export const findingCommands = (cache: RunCache, comments: FindingComments): ReadonlyArray<Command> => [
  answer(cache, comments, "swarmReview.reply"),
  resolve(cache, comments, "swarmReview.closeAsCompleted", "completed"),
  answer(cache, comments, "swarmReview.closeAsNotPlanned", "not_planned"),
  resolve(cache, comments, "swarmReview.reopen", "open"),
  defineCommand("swarmReview.copyRun", RunNodeArgs, ({ folder, entry }) =>
    inFolder(folder.key)(readResultText(entry.file)).pipe(
      Effect.flatMap((text) => Effect.promise(() => Promise.resolve(vscode.env.clipboard.writeText(text)))),
      Effect.flatMap(() => notify(vscode.l10n.t("Copied the review result. Paste it into the review viewer.")))
    )
  ),
  defineCommand("swarmReview.importRun", RunNodeArgs, ({ folder, entry }) =>
    Effect.gen(function* () {
      const incoming = yield* Effect.promise(() => Promise.resolve(vscode.env.clipboard.readText()))
      const imported = yield* inFolder(folder.key)(importReplies(entry.file, incoming))
      yield* refresh(cache)
      yield* notify(vscode.l10n.t("Imported {0} replies. {1} findings still need action.", imported.added, imported.open))
    })
  )
]
