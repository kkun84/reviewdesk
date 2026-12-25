import * as vscode from "vscode"
import { runStore, type RunStore } from "../../../services/run-store.ts"
import { runnerOf, type AppRuntime, type Report } from "../index.ts"
import { reviewDocuments } from "./documents.ts"
import { findingComments, type FindingComments } from "./finding-comments.ts"
import { foldBands } from "./fold-bands.ts"
import { historyView } from "./history-tree.ts"
import { overviewEditor } from "./overview-editor.ts"
import { loadHistory, resultFiles } from "./result-files.ts"
import { watchHistory, watchResultFile, watchWorkspaceFiles } from "./watch.ts"

interface Viewer {
  readonly store: RunStore
  readonly comments: FindingComments
  readonly disposable: vscode.Disposable
}

export const reviewViewer = (runtime: AppRuntime, reportFailures: (id: string) => Report): Viewer => {
  const runner = runnerOf(runtime)
  const reportHistory = reportFailures("reviewdesk.history")
  const store = runStore(resultFiles)
  const comments = findingComments(store, runner, reportFailures("reviewdesk.comments"))

  return {
    store,
    comments,
    disposable: vscode.Disposable.from(
      reviewDocuments(store, runner.run, comments.prepare),
      overviewEditor(store, runner, (uri) => watchResultFile(uri, reportHistory(store.load(uri.toString(), true)))),
      comments.disposable,
      historyView(store),
      foldBands(store, runner, reportFailures("reviewdesk.folds")),
      runner.start(watchWorkspaceFiles(comments.reanchor)),
      runner.start(watchHistory((changes) => reportHistory(loadHistory(store, changes))))
    )
  }
}
