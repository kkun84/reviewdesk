import { focus } from "./focus.ts"
import { AuthorBox, FindingThread, Glyph, KeepButton, OpenAnotherButton, PasteBox, Title, TreeItem } from "./refs.ts"
import { SkinChoice, StoreSkin } from "./skin.ts"
import { closeMenu, menuOpen } from "./transitions.ts"
import { CopyText, ExpireCopyNotice, ReadClipboard, StampReply, copied } from "./viewer-commands.ts"
import { ViewerDef } from "./viewer-def.ts"
import {
  canRespondTo,
  CopyTarget,
  EMPTY,
  hasUnsaved,
  isEmpty,
  isLoaded,
  load,
  onLoaded,
  respond,
  withVscode,
  type Model
} from "./viewer-model.ts"
import { setThread } from "./vscode/state.ts"
import { RUN_KEY } from "./vscode/tree.ts"

const focusShown = (model: Model) => (isLoaded(model) ? focus(Title) : focus(PasteBox))

const show = (text: string) => {
  const shown = load(text)

  return { shown, command: focusShown(shown) }
}

export const COMMON_UPDATE = {
  UpdatedPaste: ViewerDef.update("UpdatedPaste", ($, { text }) =>
    $.evolve({ page: (page) => (isEmpty(page) ? { ...page, pasted: text, clipboardFailed: false } : page) })
  ),
  SubmittedPaste: ViewerDef.update("SubmittedPaste", ($) => {
    const { page } = $.model

    if (!isEmpty(page)) return $.model

    const { shown, command } = show(page.pasted)

    return $.evolve({ page: shown }).run(command)
  }),
  ClickedReadClipboard: ViewerDef.update("ClickedReadClipboard", ($) => (isEmpty($.model.page) ? $.run(ReadClipboard.make()) : $.model)),
  ReadClipboard: ViewerDef.update("ReadClipboard", ($, { text }) => {
    if (!isEmpty($.model.page)) return $.model

    const { shown, command } = show(text)

    return $.evolve({ page: shown }).run(command)
  }),
  FailedReadClipboard: ViewerDef.update("FailedReadClipboard", ($) =>
    $.evolve({ page: (page) => (isEmpty(page) ? { ...page, clipboardFailed: true } : page) })
  ),
  ChoseSkin: ViewerDef.update("ChoseSkin", ($, { skin }) =>
    $.evolve({ skin, page: closeMenu }).run(StoreSkin.make({ skin }), focus(SkinChoice.at(skin)))
  ),
  SelectedFile: ViewerDef.update("SelectedFile", ($, { index }) =>
    $.evolve({ page: (page) => onLoaded(page, (loaded) => ({ ...loaded, selected: index })) })
  ),
  UpdatedAuthor: ViewerDef.update("UpdatedAuthor", ($, { name }) =>
    $.evolve({ page: (page) => onLoaded(page, (loaded) => ({ ...loaded, author: name })) })
  ),
  ClickedEnterAuthor: ViewerDef.update("ClickedEnterAuthor", ($) =>
    $.model.skin === "vscode"
      ? $.evolve({ page: withVscode((state) => ({ ...state, settings: true, menu: null })) }).run(focus(AuthorBox))
      : $.run(focus(AuthorBox))
  ),
  UpdatedReply: ViewerDef.update("UpdatedReply", ($, { guid, text }) =>
    $.evolve({ page: (page) => onLoaded(page, (loaded) => ({ ...loaded, drafts: { ...loaded.drafts, [guid]: text } })) })
  ),
  ClickedRespond: ViewerDef.update("ClickedRespond", ($, { guid, action }) =>
    canRespondTo($.model.page, guid, action) ? $.run(StampReply.make({ guid, action })) : $.model
  ),
  Stamped: ViewerDef.update("Stamped", ($, { guid, action, time }) => {
    const responded = (page: Model) => onLoaded(page, (loaded) => respond(loaded, guid, action, time))
    const closes = action === "completed" || action === "not_planned"

    return closes && $.model.skin === "vscode"
      ? $.evolve({ page: (page) => withVscode((state) => ({ ...setThread(state, guid, false), dismissed: false }))(responded(page)) }).run(
          focus(Glyph.at(guid))
        )
      : $.evolve({ page: (page) => withVscode((state) => ({ ...state, dismissed: false }))(responded(page)) }).run(
          focus(FindingThread.at(guid))
        )
  }),
  ClickedCopy: ViewerDef.update("ClickedCopy", ($, { target }) => {
    const { page } = $.model

    if (!isLoaded(page)) return $.model

    const copy = CopyText.make({ text: copied(page.text, target), target })

    return menuOpen(page) ? $.evolve({ page: closeMenu }).run(copy, focus(TreeItem.at(RUN_KEY))) : $.run(copy)
  }),
  Copied: ViewerDef.update("Copied", ($, { target }) =>
    isLoaded($.model.page)
      ? $.evolve({
          page: (page) =>
            onLoaded(page, (loaded) => ({
              ...loaded,
              copy: { target, result: "copied" },
              unsaved: loaded.unsaved && !CopyTarget.is("Result")(target)
            }))
        }).run(ExpireCopyNotice.make())
      : $.model
  ),
  FailedCopy: ViewerDef.update("FailedCopy", ($, { target }) =>
    $.evolve({ page: (page) => onLoaded(page, (loaded) => ({ ...loaded, copy: { target, result: "failed" } })) })
  ),
  ExpiredCopyNotice: ViewerDef.update("ExpiredCopyNotice", ($) =>
    $.evolve({ page: (page) => onLoaded(page, (loaded) => (loaded.copy?.result === "copied" ? { ...loaded, copy: null } : loaded)) })
  ),
  ClosedNotice: ViewerDef.update("ClosedNotice", ($) =>
    $.evolve({
      page: (page) =>
        onLoaded(page, (loaded) => ({ ...loaded, failure: null, copy: loaded.copy?.result === "failed" ? null : loaded.copy }))
    })
  ),
  ClickedOpenAnother: ViewerDef.update("ClickedOpenAnother", ($) => {
    const { page } = $.model

    return isLoaded(page) && hasUnsaved(page)
      ? $.evolve({ page: { ...page, discarding: true, vscode: { ...page.vscode, menu: null } } }).run(focus(KeepButton))
      : $.evolve({ page: EMPTY }).run(focus(PasteBox))
  }),
  ClickedDiscard: ViewerDef.update("ClickedDiscard", ($) => $.evolve({ page: EMPTY }).run(focus(PasteBox))),
  ClickedKeep: ViewerDef.update("ClickedKeep", ($) =>
    isLoaded($.model.page)
      ? $.evolve({ page: (page) => onLoaded(page, (loaded) => ({ ...loaded, discarding: false })) }).run(focus(OpenAnotherButton))
      : $.model
  )
}
