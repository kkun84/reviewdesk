import * as vscode from "vscode"
import { Effect } from "effect"
import { runStore, type RunStore } from "../../../services/run-store.ts"
import { reviewDocuments } from "./documents.ts"
import { findingComments, type FindingComments } from "./finding-comments.ts"
import { historyView } from "./history-tree.ts"
import { overviewEditor } from "./overview-editor.ts"
import type { Report } from "./report.ts"
import { loadHistory, resultFiles } from "./result-files.ts"
import { watchHistory, watchResultFile, watchWorkspaceFiles } from "./watch.ts"

interface Viewer {
  readonly store: RunStore
  readonly comments: FindingComments
  readonly disposable: vscode.Disposable
}

export const reviewViewer = (reportAs: (id: string) => Report): Viewer => {
  const reportHistory = reportAs("reviewdesk.history")
  const reportComments = reportAs("reviewdesk.comments")
  const store = runStore(resultFiles)
  const comments = findingComments(store, reportComments)

  return {
    store,
    comments,
    disposable: vscode.Disposable.from(
      reviewDocuments(store, comments.prepare),
      overviewEditor(store, (uri) => watchResultFile(uri, reportHistory(Effect.asVoid(store.load(uri.toString(), true))))),
      comments.disposable,
      historyView(store),
      watchWorkspaceFiles((changes) => reportComments(comments.reanchor(changes))),
      watchHistory((changes) => reportHistory(loadHistory(store, changes)))
    )
  }
}
