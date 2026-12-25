import * as vscode from "vscode"
import { Effect, Predicate } from "effect"
import type { ResponseActionKind } from "../../../core/finding-response.ts"
import { replyToFinding, saveReplyEdit } from "../../../services/result-file.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { personAuthor } from "../author.ts"
import { atUri } from "../workspace.ts"
import type { ShownReply } from "./document-threads.ts"
import { reopenEditor, startEditing, type FindingTarget } from "./finding-thread.ts"

export const respondTo = (store: RunStore, { source, guid }: FindingTarget, action: ResponseActionKind, text: string) => {
  const { file, provide } = atUri(vscode.Uri.parse(source))

  return store.write(source, provide(replyToFinding({ resultFile: file, guid, author: personAuthor(), action, text: text.trim() })))
}

export const editInPlace = ({ thread, comment, reply }: ShownReply): Effect.Effect<void> =>
  Effect.sync(() => {
    startEditing(thread, comment, reply)
  })

const bodyText = ({ body }: vscode.Comment): string => (Predicate.isString(body) ? body : body.value)

export const saveEdit = (store: RunStore, { thread, comment, reply, target }: ShownReply) => {
  const { file, provide } = atUri(vscode.Uri.parse(target.source))

  const request = { resultFile: file, guid: target.guid, replyId: reply.id, editor: personAuthor(), text: bodyText(comment).trim() }

  return store.write(target.source, provide(saveReplyEdit(request))).pipe(
    Effect.tapError(() =>
      Effect.sync(() => {
        reopenEditor(thread, comment, reply)
      })
    )
  )
}
