import { focus, reveal } from "./focus.ts"
import { EDITOR_UPDATE } from "./update-editor.ts"
import { AuthorBox, FindingThread, Glyph, MenuEntry, QuickBox, ReplyBox, ReplyButton, TreeItem } from "./refs.ts"
import { closeMenu, fileIndices, threadShown, withThread } from "./transitions.ts"
import { ViewerDef } from "./viewer-def.ts"
import { isLoaded, withVscode } from "./viewer-model.ts"
import {
  closeTab,
  criterionTab,
  dragTo,
  drop,
  fileTab,
  grab,
  navigate,
  nudge,
  openBeside,
  openTab,
  pinTab,
  resetPlace,
  selectTab,
  setReplying,
  setThread,
  splitEditor
} from "./vscode/state.ts"
import { RUN_KEY } from "./vscode/tree.ts"

const menuTarget = (key: string, at: number, count: number): number | undefined =>
  new Map([
    ["ArrowDown", (at + 1) % count],
    ["ArrowUp", (at + count - 1) % count],
    ["Home", 0],
    ["End", count - 1]
  ]).get(key)

export { vscodeSubscriptions } from "./vscode/subscriptions.ts"

export const VSCODE_UPDATE = {
  ...EDITOR_UPDATE,
  ToggledVscodeSidebar: ViewerDef.update("ToggledVscodeSidebar", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, sidebar: !state.sidebar, menu: null })) })
  ),
  ToggledVscodePanel: ViewerDef.update("ToggledVscodePanel", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, panel: !state.panel, menu: null })) })
  ),
  SwitchedVscodePanel: ViewerDef.update("SwitchedVscodePanel", ($, { tab }) =>
    $.evolve({ page: withVscode((state) => ({ ...state, panelTab: tab })) })
  ),
  OpenedVscodeTab: ViewerDef.update("OpenedVscodeTab", ($, { tab, pinned }) =>
    $.evolve({ page: withVscode((state) => ({ ...openTab(state, tab, pinned), menu: null })) })
  ),
  SelectedVscodeTab: ViewerDef.update("SelectedVscodeTab", ($, { group, tab }) =>
    $.evolve({ page: withVscode((state) => selectTab(state, group, tab)) })
  ),
  PinnedVscodeTab: ViewerDef.update("PinnedVscodeTab", ($, { group, tab }) =>
    $.evolve({ page: withVscode((state) => pinTab(state, group, tab)) })
  ),
  ClosedVscodeTab: ViewerDef.update("ClosedVscodeTab", ($, { group, tab }) =>
    $.evolve({ page: withVscode((state) => ({ ...closeTab(state, group, tab), menu: null })) })
  ),
  ClosedVscodeAll: ViewerDef.update("ClosedVscodeAll", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, groups: [{ tabs: [], active: null, preview: null }], group: 0, menu: null })) })
  ),
  SplitVscodeEditor: ViewerDef.update("SplitVscodeEditor", ($) => $.evolve({ page: withVscode(splitEditor) })),
  FocusedVscodeGroup: ViewerDef.update("FocusedVscodeGroup", ($, { group }) =>
    isLoaded($.model.page) && $.model.page.vscode.group === group
      ? $.model
      : $.evolve({ page: withVscode((state) => ({ ...state, group })) })
  ),
  OpenedVscodeCriterion: ViewerDef.update("OpenedVscodeCriterion", ($, { id }) =>
    $.evolve({ page: withVscode((state) => openBeside(state, criterionTab(id))) })
  ),
  NavigatedVscode: ViewerDef.update("NavigatedVscode", ($, { direction }) =>
    $.evolve({ page: withVscode((state) => ({ ...navigate(state, direction), menu: null })) })
  ),
  ToggledVscodeThread: ViewerDef.update("ToggledVscodeThread", ($, { guid }) => {
    const shown = threadShown($.model.page, guid)

    return $.evolve({ page: withThread(guid, !shown) }).run(shown ? focus(Glyph.at(guid)) : focus(FindingThread.at(guid)))
  }),
  OpenedVscodeReply: ViewerDef.update("OpenedVscodeReply", ($, { guid }) =>
    $.evolve({ page: withVscode((state) => setReplying(state, guid, true)) }).run(focus(ReplyBox.at(guid)))
  ),
  ClosedVscodeReply: ViewerDef.update("ClosedVscodeReply", ($, { guid }) =>
    $.evolve({ page: withVscode((state) => setReplying(state, guid, false)) }).run(focus(ReplyButton.at(guid)))
  ),
  GrabbedVscodeWidget: ViewerDef.update("GrabbedVscodeWidget", ($, { guid, mode, x, y, from }) =>
    $.evolve({ page: withVscode((state) => grab(state, guid, mode, x, y, from)) })
  ),
  DraggedVscodeWidget: ViewerDef.update("DraggedVscodeWidget", ($, { x, y }) =>
    $.evolve({ page: withVscode((state) => dragTo(state, x, y)) })
  ),
  DroppedVscodeWidget: ViewerDef.update("DroppedVscodeWidget", ($) => $.evolve({ page: withVscode(drop) })),
  NudgedVscodeWidget: ViewerDef.update("NudgedVscodeWidget", ($, { guid, x, y, from }) =>
    $.evolve({ page: withVscode((state) => nudge(state, guid, x, y, from)) })
  ),
  ResetVscodeWidget: ViewerDef.update("ResetVscodeWidget", ($, { guid, docked }) =>
    $.evolve({ page: withVscode((state) => resetPlace(state, guid, docked)) })
  ),
  FocusedVscodeWidget: ViewerDef.update("FocusedVscodeWidget", ($, { guid }) =>
    isLoaded($.model.page) && $.model.page.vscode.front === guid
      ? $.model
      : $.evolve({ page: withVscode((state) => ({ ...state, front: guid })) })
  ),
  MeasuredVscodeEditor: ViewerDef.update("MeasuredVscodeEditor", ($, { group, measure }) =>
    $.evolve({ page: withVscode((state) => ({ ...state, measures: { ...state.measures, [String(group)]: measure } })) })
  ),
  ToggledVscodeDiff: ViewerDef.update("ToggledVscodeDiff", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, inline: !state.inline })) })
  ),
  FilteredVscodeComments: ViewerDef.update("FilteredVscodeComments", ($, { text }) =>
    $.evolve({ page: withVscode((state) => ({ ...state, filter: text })) })
  ),
  ToggledVscodeCommentFile: ViewerDef.update("ToggledVscodeCommentFile", ($, { file }) =>
    $.evolve({
      page: withVscode((state) => ({
        ...state,
        foldedFiles: state.foldedFiles.includes(file) ? state.foldedFiles.filter((kept) => kept !== file) : [...state.foldedFiles, file]
      }))
    })
  ),
  RevealedVscodeThread: ViewerDef.update("RevealedVscodeThread", ($, { guid, file }) =>
    $.evolve({ page: withVscode((state) => ({ ...setThread(openTab(state, fileTab(file), true), guid, true), front: guid })) }).run(
      reveal(FindingThread.at(guid)),
      focus(FindingThread.at(guid))
    )
  ),
  OpenedVscodeMenu: ViewerDef.update("OpenedVscodeMenu", ($, { kind, x, y }) => {
    const { page } = $.model
    const same = isLoaded(page) && page.vscode.menu?.kind === kind

    return same
      ? $.evolve({ page: closeMenu })
      : $.evolve({ page: withVscode((state) => ({ ...state, menu: { kind, x, y }, focus: kind === "run" ? RUN_KEY : state.focus })) }).run(
          focus(MenuEntry.at(0))
        )
  }),
  ClosedVscodeMenu: ViewerDef.update("ClosedVscodeMenu", ($) => {
    const { page } = $.model
    const run = isLoaded(page) && page.vscode.menu?.kind === "run"

    return run ? $.evolve({ page: closeMenu }).run(focus(TreeItem.at(RUN_KEY))) : $.evolve({ page: closeMenu })
  }),
  PressedVscodeMenuKey: ViewerDef.update("PressedVscodeMenuKey", ($, { key, at, count }) => {
    const target = menuTarget(key, at, count)

    return target === undefined ? $.evolve({ page: closeMenu }).run(focus(TreeItem.at(RUN_KEY))) : $.run(focus(MenuEntry.at(target)))
  }),
  OpenedVscodeSettings: ViewerDef.update("OpenedVscodeSettings", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, settings: true, menu: null })) }).run(focus(AuthorBox))
  ),
  ClosedVscodeSettings: ViewerDef.update("ClosedVscodeSettings", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, settings: false })) })
  ),
  OpenedVscodeQuick: ViewerDef.update("OpenedVscodeQuick", ($, { mode }) =>
    $.evolve({ page: withVscode((state) => ({ ...state, quick: { mode, text: "", at: 0 }, menu: null })) }).run(focus(QuickBox))
  ),
  DismissedVscodeUnsaved: ViewerDef.update("DismissedVscodeUnsaved", ($) =>
    $.evolve({ page: withVscode((state) => ({ ...state, dismissed: true })) })
  ),
  CollapsedVscodeComments: ViewerDef.update("CollapsedVscodeComments", ($) =>
    $.evolve({ page: withVscode((state, loaded) => ({ ...state, foldedFiles: fileIndices(loaded) })) })
  ),
  Ticked: ViewerDef.update("Ticked", ($, { time }) => $.evolve({ page: withVscode((state) => ({ ...state, now: time })) }))
}
