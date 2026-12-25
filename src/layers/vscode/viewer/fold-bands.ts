import * as vscode from "vscode"
import { Effect } from "effect"
import { collapsedFolds } from "../../../core/folding.ts"
import type { LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { Report, Runner } from "../index.ts"
import { foldsIn, lastFilledLine } from "./folds.ts"
import { isReviewed } from "./reviewed-file.ts"

const BAND_WIDTH = "300vw"

const CODE_SHIFT = "9999vw"

const unfoldIcon = (color: string): vscode.Uri =>
  vscode.Uri.parse(
    `data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="${color}"><path d="M4.5 4.5 8 1l3.5 3.5m-7 3L8 11l3.5-3.5"/></svg>`
    )}`
  )

const isReviewedText = ({ document, viewColumn }: vscode.TextEditor): boolean =>
  isReviewed(document) &&
  vscode.window.tabGroups.all.some(
    ({ activeTab, viewColumn: column }) =>
      column === viewColumn && activeTab?.input instanceof vscode.TabInputText && activeTab.input.uri.toString() === document.uri.toString()
  )

const collapsedIn = (store: RunStore, editor: vscode.TextEditor): ReadonlyArray<LineSpan> =>
  isReviewedText(editor)
    ? collapsedFolds(
        lastFilledLine(editor.document),
        foldsIn(store, editor.document),
        editor.visibleRanges.map(({ start, end }) => ({ startLine: start.line + 1, endLine: end.line + 1 }))
      )
    : []

const bandDecorations = () => {
  const code = vscode.window.createTextEditorDecorationType({ isWholeLine: true, opacity: "0" })

  const band = vscode.window.createTextEditorDecorationType({
    before: {
      width: BAND_WIDTH,
      height: "100%",
      margin: `0 -${BAND_WIDTH} 0 -1px`,
      backgroundColor: new vscode.ThemeColor("diffEditor.unchangedRegionBackground"),
      color: new vscode.ThemeColor("diffEditor.unchangedRegionForeground"),
      border: "1px solid"
    },
    after: { margin: `0 -${CODE_SHIFT} 0 0` },
    light: { before: { borderColor: "#73737322" }, after: { contentIconPath: unfoldIcon("#3b3b3b") } },
    dark: { before: { borderColor: "#00000033" }, after: { contentIconPath: unfoldIcon("#cccccc") } }
  })

  return {
    disposable: vscode.Disposable.from(code, band),
    show: (editor: vscode.TextEditor, folds: ReadonlyArray<LineSpan>): void => {
      const lines = folds.map(({ startLine }) => editor.document.lineAt(startLine - 1).range)
      editor.setDecorations(code, lines)
      editor.setDecorations(
        band,
        folds.map(({ startLine, endLine }) => ({
          range: new vscode.Range(startLine - 1, 0, startLine - 1, 0),
          renderOptions: { before: { contentText: `\u00A0\u00A0\u00A0${vscode.l10n.t("{0} hidden lines", endLine - startLine + 1)}` } }
        }))
      )
    }
  }
}

const isPressed = ({ kind, selections }: vscode.TextEditorSelectionChangeEvent): boolean =>
  selections.length === 1 &&
  selections.every(({ isSingleLine, isEmpty }) => isSingleLine && (!isEmpty || kind === vscode.TextEditorSelectionChangeKind.Mouse))

export const foldBands = (store: RunStore, { start }: Runner, report: Report): vscode.Disposable => {
  const bands = bandDecorations()

  const show = (editor: vscode.TextEditor): void => {
    bands.show(editor, collapsedIn(store, editor))
  }

  const showAll = (): void => {
    for (const editor of vscode.window.visibleTextEditors) show(editor)
  }

  const unfold = (event: vscode.TextEditorSelectionChangeEvent): void => {
    const { line } = event.textEditor.selection.active

    if (!isPressed(event) || !collapsedIn(store, event.textEditor).some(({ startLine }) => startLine === line + 1)) return

    start(report(Effect.promise(() => vscode.commands.executeCommand("editor.unfold", { selectionLines: [line] }))))
  }

  showAll()

  return vscode.Disposable.from(
    bands.disposable,
    store.onDidChange(showAll),
    vscode.window.onDidChangeVisibleTextEditors(showAll),
    vscode.window.tabGroups.onDidChangeTabs(showAll),
    vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor }) => {
      if (isReviewed(textEditor.document)) show(textEditor)
    }),
    vscode.window.onDidChangeTextEditorSelection(unfold)
  )
}
