import { Effect, Schema } from "effect"
import type { ResponseActionKind } from "../../core/finding-response.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { FindingTarget } from "../../layers/vscode/viewer/finding-thread.ts"
import { replyAtSource } from "../../layers/vscode/viewer/result-uri.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { applyFix, openCurrent, showCriterion } from "../../layers/vscode/viewer/thread-actions.ts"
import { InvalidCommandArguments, type CommandError } from "../../services/errors.ts"
import { RESPONSE_COMMANDS, type COMMAND_USE_CASES, type CommandId } from "./command-use-cases.ts"
import { defineCommand } from "./commands.ts"

const CommentReplyArgs = Schema.Struct({ thread: Schema.Unknown, text: Schema.String })

export const findingCommands = (cache: RunCache, comments: FindingComments) => {
  const targetOf = (command: CommandId, { thread }: Pick<typeof CommentReplyArgs.Type, "thread">) =>
    Effect.fromNullishOr([...comments.targets].find(([known]) => known === thread)?.[1]).pipe(
      Effect.mapError(() => new InvalidCommandArguments({ command, detail: "not a finding thread" }))
    )

  const replyOn = (target: FindingTarget, action: ResponseActionKind, text: string) =>
    replyAtSource(cache, target.source, target.guid, action, text.trim())

  const reply = <Action extends ResponseActionKind>(action: Action) =>
    defineCommand(RESPONSE_COMMANDS[action], "finding.respond", CommentReplyArgs, (args) =>
      targetOf(RESPONSE_COMMANDS[action], args).pipe(Effect.flatMap((target) => replyOn(target, action, args.text)))
    )

  const onThread = <Id extends CommandId>(
    id: Id,
    useCase: (typeof COMMAND_USE_CASES)[Id],
    run: (target: FindingTarget) => Effect.Effect<unknown, CommandError>
  ) => defineCommand(id, useCase, Schema.Unknown, (thread) => targetOf(id, { thread }).pipe(Effect.flatMap(run)))

  return [
    reply("comment"),
    reply("complete"),
    reply("dismiss"),
    onThread(RESPONSE_COMMANDS.reopen, "finding.respond", (target) => replyOn(target, "reopen", "")),
    onThread("reviewdesk.openCurrent", "workspace-file.open", openCurrent),
    onThread("reviewdesk.applyFix", "fix.apply", applyFix),
    onThread("reviewdesk.openCriterion", "criterion.open", showCriterion)
  ]
}
