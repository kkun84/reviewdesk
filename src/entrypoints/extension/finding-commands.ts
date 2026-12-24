import { Effect, Schema } from "effect"
import type { ResponseActionKind } from "../../core/finding-response.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { replyAtSource } from "../../layers/vscode/viewer/reply.ts"
import { InvalidCommandArguments } from "../../services/errors.ts"
import type { RunStore } from "../../services/run-store.ts"
import { RESPONSE_COMMANDS } from "./command-use-cases.ts"
import { defineCommand, ThreadArg } from "./commands.ts"
import { threadCommands } from "./thread-commands.ts"

const CommentReplyArgs = Schema.Struct({ thread: ThreadArg, text: Schema.String })

type CommentReply = typeof CommentReplyArgs.Type

const respond = (store: RunStore, comments: FindingComments, action: ResponseActionKind, { thread, text }: CommentReply) =>
  Effect.gen(function* () {
    const target = yield* Effect.fromNullishOr(comments.targetOf(thread)).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command: RESPONSE_COMMANDS[action], detail: "not a finding thread" }))
    )

    return yield* replyAtSource(store, target.source, target.guid, action, text.trim())
  })

export const findingCommands = (store: RunStore, comments: FindingComments) => [
  defineCommand(RESPONSE_COMMANDS.comment, "finding.respond", CommentReplyArgs, (reply) => respond(store, comments, "comment", reply)),
  defineCommand(RESPONSE_COMMANDS.complete, "finding.respond", CommentReplyArgs, (reply) => respond(store, comments, "complete", reply)),
  defineCommand(RESPONSE_COMMANDS.dismiss, "finding.respond", CommentReplyArgs, (reply) => respond(store, comments, "dismiss", reply)),
  defineCommand(RESPONSE_COMMANDS.reopen, "finding.respond", ThreadArg, (thread) =>
    respond(store, comments, "reopen", { thread, text: "" })
  ),
  ...threadCommands(comments)
]
