import { Effect, Schema } from "effect"
import type { ResponseActionKind } from "../../core/finding-response.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { replyAtSource } from "../../layers/vscode/viewer/result-uri.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { InvalidCommandArguments } from "../../services/errors.ts"
import { RESPONSE_COMMANDS } from "./command-use-cases.ts"
import { defineCommand } from "./commands.ts"
import { threadCommands } from "./thread-commands.ts"

const CommentReplyArgs = Schema.Struct({ thread: Schema.Unknown, text: Schema.String })

type CommentReply = typeof CommentReplyArgs.Type

const respond = (cache: RunCache, comments: FindingComments, action: ResponseActionKind, { thread, text }: CommentReply) =>
  Effect.gen(function* () {
    const target = yield* Effect.fromNullishOr([...comments.targets].find(([known]) => known === thread)?.[1]).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command: RESPONSE_COMMANDS[action], detail: "not a finding thread" }))
    )

    return yield* replyAtSource(cache, target.source, target.guid, action, text.trim())
  })

export const findingCommands = (cache: RunCache, comments: FindingComments) => [
  defineCommand(RESPONSE_COMMANDS.comment, "finding.respond", CommentReplyArgs, (reply) => respond(cache, comments, "comment", reply)),
  defineCommand(RESPONSE_COMMANDS.complete, "finding.respond", CommentReplyArgs, (reply) => respond(cache, comments, "complete", reply)),
  defineCommand(RESPONSE_COMMANDS.dismiss, "finding.respond", CommentReplyArgs, (reply) => respond(cache, comments, "dismiss", reply)),
  defineCommand(RESPONSE_COMMANDS.reopen, "finding.respond", Schema.Unknown, (thread) =>
    respond(cache, comments, "reopen", { thread, text: "" })
  ),
  ...threadCommands(comments)
]
