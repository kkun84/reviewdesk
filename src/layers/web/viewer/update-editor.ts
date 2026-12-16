import { folderKeys } from "./transitions.ts"
import { ViewerDef } from "./viewer-def.ts"
import { withVscode } from "./viewer-model.ts"
import type { VscodeState } from "./vscode/state.ts"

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

export const EDITOR_UPDATE = {
  ClickedVscodeLine: ViewerDef.update("ClickedVscodeLine", ($, { tab, line }) =>
    $.evolve({ page: withVscode((state) => moveCursor(state, tab, line)) })
  ),
  PressedVscodeEditorKey: ViewerDef.update("PressedVscodeEditorKey", ($, { tab, key }) =>
    $.evolve({ page: withVscode((state) => moveCursor(state, tab, (state.cursors[tab]?.line ?? 0) + (STEPS.get(key) ?? 0))) })
  ),
  CollapsedVscodeTree: ViewerDef.update("CollapsedVscodeTree", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, folded: folderKeys($.model.page) })) })
  )
}
