import * as vscode from "vscode"
import type { ResponseActionKind } from "../../../core/finding-response.ts"
import { replyToFinding } from "../../../services/result-file.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { personAuthor } from "../author.ts"
import { atUri } from "../workspace.ts"
import type { FindingTarget } from "./finding-thread.ts"

export const respondTo = (store: RunStore, { source, guid }: FindingTarget, action: ResponseActionKind, text: string) => {
  const { file, provide } = atUri(vscode.Uri.parse(source))

  return store.write(source, provide(replyToFinding({ resultFile: file, guid, author: personAuthor(), action, text: text.trim() })))
}
