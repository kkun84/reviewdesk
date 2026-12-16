import { focus } from "./focus.ts"
import { Editor } from "./refs.ts"
import { folderKeys, runOf } from "./transitions.ts"
import { ViewerDef } from "./viewer-def.ts"
import { isLoaded, withVscode, type Model } from "./viewer-model.ts"
import { quickFiles, quickLine } from "./vscode/quick-input.ts"
import { activeTab, fileTab, openTab, type VscodeState } from "./vscode/state.ts"

const PAGE = 20

const STEPS = new Map([
  ["ArrowUp", -1],
  ["ArrowDown", 1],
  ["PageUp", -PAGE],
  ["PageDown", PAGE]
])

const moveCursor = (state: VscodeState, tab: string, line: number): VscodeState => ({
  ...state,
  cursors: { ...state.cursors, [tab]: { line: Math.max(0, line), column: 0 } }
})

const submitQuick = (page: Model): Model => {
  const run = runOf(page)

  if (run === undefined || !isLoaded(page) || page.vscode.quick === null) return page

  const { quick } = page.vscode
  const tab = activeTab(page.vscode)

  if (quick.mode === "line") {
    const line = quickLine(quick.text)

    return withVscode((state) => ({ ...(Number.isNaN(line) || tab === null ? state : moveCursor(state, tab, line - 1)), quick: null }))(
      page
    )
  }

  const files = quickFiles(run, quick.text)
  const chosen = files[((quick.at % Math.max(files.length, 1)) + files.length) % Math.max(files.length, 1)]

  return withVscode((state) => ({ ...(chosen === undefined ? state : openTab(state, fileTab(chosen.index), true)), quick: null }))(page)
}

export const EDITOR_UPDATE = {
  ClickedVscodeLine: ViewerDef.update("ClickedVscodeLine", ($, { tab, line }) =>
    $.evolve({ page: withVscode((state) => moveCursor(state, tab, line)) })
  ),
  PressedVscodeEditorKey: ViewerDef.update("PressedVscodeEditorKey", ($, { tab, key }) =>
    $.evolve({ page: withVscode((state) => moveCursor(state, tab, (state.cursors[tab]?.line ?? 0) + (STEPS.get(key) ?? 0))) })
  ),
  UpdatedVscodeQuick: ViewerDef.update("UpdatedVscodeQuick", ($, { text }) =>
    $.evolve({ page: withVscode((state) => (state.quick === null ? state : { ...state, quick: { ...state.quick, text, at: 0 } })) })
  ),
  PressedVscodeQuickKey: ViewerDef.update("PressedVscodeQuickKey", ($, { key }) => {
    const { page } = $.model
    const group = isLoaded(page) ? page.vscode.group : 0

    if (key === "Enter") return $.evolve({ page: submitQuick(page) }).run(focus(Editor.at(group)))

    if (key === "Escape") return $.evolve({ page: withVscode((state) => ({ ...state, quick: null })) }).run(focus(Editor.at(group)))

    const step = key === "ArrowDown" ? 1 : -1

    return $.evolve({
      page: withVscode((state) => (state.quick === null ? state : { ...state, quick: { ...state.quick, at: state.quick.at + step } }))
    })
  }),
  ChoseVscodeQuick: ViewerDef.update("ChoseVscodeQuick", ($, { at }) => {
    const page = withVscode((state) => (state.quick === null ? state : { ...state, quick: { ...state.quick, at } }))($.model.page)

    return $.evolve({ page: submitQuick(page) })
  }),
  ClosedVscodeQuick: ViewerDef.update("ClosedVscodeQuick", ($) => $.evolve({ page: withVscode((state) => ({ ...state, quick: null })) })),
  CollapsedVscodeTree: ViewerDef.update("CollapsedVscodeTree", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, folded: folderKeys($.model.page) })) })
  )
}
