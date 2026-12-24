import { randomBytes } from "node:crypto"
import * as vscode from "vscode"
import { Effect, Schema } from "effect"
import { filesWithFindings } from "../../../core/run-view.ts"
import { resultId } from "../../../core/review-run.ts"
import type { RunContent } from "../../../services/history.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { openCriterion, openTarget, OVERVIEW_VIEW_TYPE } from "./open.ts"
import { firstLine, overviewHtml } from "./run-overview.ts"

const isOverviewMessage = Schema.is(Schema.Union([Schema.Struct({ file: Schema.Finite }), Schema.Struct({ criterion: Schema.Finite })]))

const displayFile = (uri: vscode.Uri): string => {
  if (vscode.workspace.getWorkspaceFolder(uri) !== undefined) return vscode.workspace.asRelativePath(uri, false)

  return uri.scheme === "file" ? uri.fsPath : uri.toString()
}

export const overviewEditor = (store: RunStore, watchFile: (uri: vscode.Uri) => vscode.Disposable): vscode.Disposable => {
  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument: async (uri) => {
      const source = uri.toString()
      await Effect.runPromise(store.load(source))
      const watcher = watchFile(uri)

      return {
        uri,
        dispose: () => {
          watcher.dispose()
        }
      }
    },
    resolveCustomEditor: async (document, webviewPanel) => {
      const source = document.uri.toString()
      const nonce = randomBytes(16).toString("hex")
      let rendered = ""
      let shown: RunContent | undefined
      webviewPanel.webview.options = { enableScripts: true, localResourceRoots: [] }

      const render = async (): Promise<void> => {
        const content = store.content(source) ?? (await Effect.runPromise(store.load(source)))

        if (content === shown) return

        shown = content
        const html = overviewHtml({ ...content, id: resultId(document.uri.path), file: displayFile(document.uri) }, nonce)

        if (html !== rendered) {
          rendered = html
          webviewPanel.webview.html = html
        }
      }

      await render()

      const subscription = store.onDidChange(() => {
        void render()
      })

      const messages = webviewPanel.webview.onDidReceiveMessage((raw) => {
        const received: unknown = raw

        const run = store.run(source)

        if (run === undefined || !isOverviewMessage(received)) return

        if ("criterion" in received) {
          const rule = run.rules[received.criterion]

          if (rule !== undefined) void openCriterion(source, run, rule.id)

          return
        }

        const file = filesWithFindings(run)[received.file]

        if (file !== undefined) {
          void openTarget(run, { source, artifact: file.artifact, pair: file.pair, line: firstLine(file) })
        }
      })

      webviewPanel.onDidDispose(() => {
        subscription.dispose()
        messages.dispose()
      })
    }
  }

  return vscode.window.registerCustomEditorProvider(OVERVIEW_VIEW_TYPE, provider, {
    webviewOptions: { enableFindWidget: true },
    supportsMultipleEditorsPerDocument: true
  })
}
