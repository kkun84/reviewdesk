import { randomBytes } from "node:crypto"
import * as vscode from "vscode"
import { Effect, Schema } from "effect"
import { resultId } from "../../../core/review-run.ts"
import type { RunContent } from "../../../services/history.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { Runner } from "../index.ts"
import type { LogView } from "../logger.ts"
import { OVERVIEW_VIEW_TYPE } from "./open.ts"
import { linkCommand, overviewHtml } from "./run-overview.ts"

const isOverviewMessage = Schema.is(Schema.Union([Schema.Struct({ file: Schema.String }), Schema.Struct({ criterion: Schema.Finite })]))

const displayFile = (uri: vscode.Uri): string => {
  if (vscode.workspace.getWorkspaceFolder(uri) !== undefined) return vscode.workspace.asRelativePath(uri, false)

  return uri.scheme === "file" ? uri.fsPath : uri.toString()
}

export const overviewEditor = (
  store: RunStore,
  { run, start }: Runner,
  watchFile: (uri: vscode.Uri) => Effect.Effect<void, never, LogView>
): vscode.Disposable => {
  const provider: vscode.CustomReadonlyEditorProvider = {
    openCustomDocument: async (uri) => {
      const source = uri.toString()
      await run(store.load(source))
      const watcher = start(watchFile(uri))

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

      const render = Effect.gen(function* () {
        const content = store.content(source) ?? (yield* store.load(source))

        if (content === shown) return

        shown = content
        const html = overviewHtml({ ...content, id: resultId(document.uri.path), file: displayFile(document.uri) }, nonce)

        if (html !== rendered) {
          rendered = html
          webviewPanel.webview.html = html
        }
      })

      await run(render)

      const subscription = store.onDidChange(() => {
        start(render)
      })

      const messages = webviewPanel.webview.onDidReceiveMessage((raw) => {
        const message: unknown = raw
        const shownRun = store.run(source)
        const link = shownRun === undefined || !isOverviewMessage(message) ? undefined : linkCommand(shownRun, source, message)

        if (link !== undefined) void vscode.commands.executeCommand(link.command, link.target)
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
