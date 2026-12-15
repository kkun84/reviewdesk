import { Effect, Schema } from "effect"
import type { FindingState } from "../../core/review-run.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { replyAtSource } from "../../layers/vscode/viewer/result-uri.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { InvalidCommandArguments, MissingReplyText } from "../../services/errors.ts"
import { defineCommand, type Command } from "./commands.ts"
import { currentFileCommands } from "./current-file.ts"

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

    return yield* replyAtSource(cache, target.source, target.guid, text.trim(), state)
  })

const answer = (cache: RunCache, comments: FindingComments, id: string, state?: FindingState): Command =>
  defineCommand(id, CommentReplyArgs, (reply) => respond(cache, comments, id, reply, state))

const resolve = (cache: RunCache, comments: FindingComments, id: string, state: FindingState): Command =>
  defineCommand(id, Schema.Unknown, (thread) => respond(cache, comments, id, { thread, text: "" }, state))

export const findingCommands = (cache: RunCache, comments: FindingComments): ReadonlyArray<Command> => [
  answer(cache, comments, "swarmReview.reply"),
  answer(cache, comments, "swarmReview.closeAsCompleted", "completed"),
  answer(cache, comments, "swarmReview.closeAsNotPlanned", "not_planned"),
  resolve(cache, comments, "swarmReview.reopen", "open"),
  ...currentFileCommands(comments)
]
