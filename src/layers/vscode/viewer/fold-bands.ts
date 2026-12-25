import * as vscode from "vscode"
import { Effect } from "effect"
import { collapsedFolds, unfoldedLines } from "../../../core/folding.ts"
import type { LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import type { Report, Runner } from "../index.ts"
import { foldsIn, lastFilledLine, openTabUris } from "./folds.ts"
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

const visibleLines = ({ visibleRanges }: vscode.TextEditor): ReadonlyArray<LineSpan> =>
  visibleRanges.map(({ start, end }) => ({ startLine: start.line + 1, endLine: end.line + 1 }))

const foldsShownIn = (store: RunStore, editor: vscode.TextEditor): ReadonlyArray<LineSpan> =>
  isReviewedText(editor) ? foldsIn(store, editor.document) : []

const collapsedIn = (folds: ReadonlyArray<LineSpan>, editor: vscode.TextEditor): ReadonlyArray<LineSpan> =>
  collapsedFolds(lastFilledLine(editor.document), folds, visibleLines(editor))

const bandOptions = ({ startLine, endLine }: LineSpan): vscode.DecorationInstanceRenderOptions => ({
  before: { contentText: `\u00A0\u00A0\u00A0${vscode.l10n.t("{0} hidden lines", endLine - startLine + 1)}` },
  after: { margin: `0 -${CODE_SHIFT} 0 0` },
  light: { after: { contentIconPath: unfoldIcon("#3b3b3b") } },
  dark: { after: { contentIconPath: unfoldIcon("#cccccc") } }
})

const bandDecoration = (): vscode.TextEditorDecorationType =>
  vscode.window.createTextEditorDecorationType({
    before: {
      width: BAND_WIDTH,
      height: "100%",
      margin: `0 -${BAND_WIDTH} 0 -1px`,
      backgroundColor: new vscode.ThemeColor("diffEditor.unchangedRegionBackground"),
      color: new vscode.ThemeColor("diffEditor.unchangedRegionForeground"),
      border: "1px solid"
    },
    light: { before: { borderColor: "#73737322" } },
    dark: { before: { borderColor: "#00000033" } }
  })

const unfoldedDecoration = (): vscode.TextEditorDecorationType =>
  vscode.window.createTextEditorDecorationType({
    isWholeLine: true,
    backgroundColor: new vscode.ThemeColor("diffEditor.unchangedCodeBackground")
  })

const isPressed = ({ kind, selections }: vscode.TextEditorSelectionChangeEvent): boolean =>
  selections.length === 1 &&
  selections.every(({ isSingleLine, isEmpty }) => isSingleLine && (!isEmpty || kind === vscode.TextEditorSelectionChangeKind.Mouse))

export const foldBands = (store: RunStore, { start }: Runner, report: Report): vscode.Disposable => {
  const band = bandDecoration()
  const unfolded = unfoldedDecoration()
  const folded = new Set(openTabUris())

  const show = (editor: vscode.TextEditor): void => {
    const folds = foldsShownIn(store, editor)
    const collapsed = collapsedIn(folds, editor)
    const key = editor.document.uri.toString()

    if (collapsed.length > 0) folded.add(key)

    editor.setDecorations(
      unfolded,
      folded.has(key)
        ? unfoldedLines(folds, visibleLines(editor)).map(({ startLine, endLine }) => new vscode.Range(startLine - 1, 0, endLine - 1, 0))
        : []
    )
    editor.setDecorations(
      band,
      collapsed.map((fold) => ({
        range: new vscode.Range(fold.startLine - 1, 0, fold.startLine - 1, 0),
        renderOptions: bandOptions(fold)
      }))
    )
  }

  const showAll = (): void => {
    for (const editor of vscode.window.visibleTextEditors) show(editor)
  }

  const unfold = (event: vscode.TextEditorSelectionChangeEvent): void => {
    const { line } = event.textEditor.selection.active

    if (
      !isPressed(event) ||
      !collapsedIn(foldsShownIn(store, event.textEditor), event.textEditor).some(({ startLine }) => startLine === line + 1)
    )
      return

    start(
      report(
        Effect.promise(async () => {
          await vscode.commands.executeCommand("editor.unfold", { selectionLines: [line] })
          event.textEditor.revealRange(new vscode.Range(line + 1, 0, line + 1, 0))
        })
      )
    )
  }

  showAll()

  return vscode.Disposable.from(
    band,
    unfolded,
    store.onDidChange(showAll),
    vscode.window.onDidChangeVisibleTextEditors(showAll),
    vscode.window.tabGroups.onDidChangeTabs(showAll),
    vscode.window.onDidChangeTextEditorVisibleRanges(({ textEditor }) => {
      if (isReviewed(textEditor.document)) show(textEditor)
    }),
    vscode.window.onDidChangeTextEditorSelection(unfold)
  )
}
