import { Effect, Schema } from "effect"
import type { ResponseActionKind } from "../../core/finding-response.ts"
import { applyFix } from "../../layers/vscode/viewer/apply-fix.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { openCriterion, openCurrent } from "../../layers/vscode/viewer/open-from-finding.ts"
import { SHOW_HISTORY_COMMAND } from "../../layers/vscode/viewer/finding-thread.ts"
import { editInPlace, respondTo, saveEdit } from "../../layers/vscode/viewer/reply.ts"
import type { RunStore } from "../../services/run-store.ts"
import { RESPONSE_COMMANDS } from "./command-use-cases.ts"
import { defineCommand } from "./commands.ts"

const CommentReplyArgs = Schema.Struct({ thread: Schema.Unknown, text: Schema.String })

const ReplyHistoryArgs = Schema.Struct({
  id: Schema.String,
  view: Schema.Struct({ open: Schema.Boolean, time: Schema.optional(Schema.String) })
})

export const findingCommands = (store: RunStore, { targetOf, replyAt, showHistory, stopEditing, move }: FindingComments) => {
  const respond = (action: ResponseActionKind) => (reply: typeof CommentReplyArgs.Type) =>
    Effect.flatMap(targetOf(reply), (target) => respondTo(store, target, action, reply.text))

  return [
    defineCommand(RESPONSE_COMMANDS.comment, "finding.respond", CommentReplyArgs, respond("comment")),
    defineCommand(RESPONSE_COMMANDS.complete, "finding.respond", CommentReplyArgs, respond("complete")),
    defineCommand(RESPONSE_COMMANDS.dismiss, "finding.respond", CommentReplyArgs, respond("dismiss")),
    defineCommand(RESPONSE_COMMANDS.reopen, "finding.respond", Schema.Unknown, (thread) => respond("reopen")({ thread, text: "" })),
    defineCommand("reviewdesk.editReply", "finding.edit-reply", Schema.Unknown, (comment) =>
      Effect.flatMap(replyAt({ comment }), editInPlace)
    ),
    defineCommand("reviewdesk.saveReply", "finding.edit-reply", Schema.Unknown, (comment) =>
      Effect.flatMap(replyAt({ comment }), (shown) => Effect.andThen(saveEdit(store, shown), stopEditing(shown)))
    ),
    defineCommand("reviewdesk.cancelEdit", "finding.edit-reply", Schema.Unknown, (comment) =>
      Effect.flatMap(replyAt({ comment }), stopEditing)
    ),
    defineCommand(SHOW_HISTORY_COMMAND, "finding.view-history", ReplyHistoryArgs, ({ id, view }) => showHistory(id, view)),
    defineCommand("reviewdesk.openCurrent", "workspace-file.open", Schema.Unknown, (thread) =>
      Effect.flatMap(targetOf({ thread }), openCurrent)
    ),
    defineCommand("reviewdesk.applyFix", "fix.apply", Schema.Unknown, (thread) => Effect.flatMap(targetOf({ thread }), applyFix)),
    defineCommand("reviewdesk.openCriterion", "criterion.open", Schema.Unknown, (thread) =>
      Effect.flatMap(targetOf({ thread }), openCriterion)
    ),
    defineCommand("reviewdesk.previousFinding", "finding.navigate", Schema.Unknown, (thread) => move({ thread }, "previous")),
    defineCommand("reviewdesk.nextFinding", "finding.navigate", Schema.Unknown, (thread) => move({ thread }, "next"))
  ]
}
