import { focus } from "./focus.ts"
import { closeReply, expandGap, openReply, toggleCollapsed, toggleShown, toggleViewed } from "./github/state.ts"
import { GithubTabButton, ReplyBox, ReplyButton } from "./refs.ts"
import { nextTab } from "./transitions.ts"
import { ViewerDef } from "./viewer-def.ts"
import { isLoaded, withGithub } from "./viewer-model.ts"

export const GITHUB_UPDATE = {
  SwitchedGithubTab: ViewerDef.update("SwitchedGithubTab", ($, { tab }) => $.evolve({ page: withGithub((state) => ({ ...state, tab })) })),
  PressedGithubTabKey: ViewerDef.update("PressedGithubTabKey", ($, { key }) => {
    const { page } = $.model

    if (!isLoaded(page)) return $.model

    const tab = nextTab(page.github.tab, key)

    return $.evolve({ page: withGithub((state) => ({ ...state, tab })) }).run(focus(GithubTabButton.at(tab)))
  }),
  ToggledGithubTree: ViewerDef.update("ToggledGithubTree", ($) =>
    $.evolve({ page: withGithub((state) => ({ ...state, tree: !state.tree })) })
  ),
  FilteredGithubFiles: ViewerDef.update("FilteredGithubFiles", ($, { text }) =>
    $.evolve({ page: withGithub((state) => ({ ...state, filter: text })) })
  ),
  ToggledGithubFile: ViewerDef.update("ToggledGithubFile", ($, { index }) =>
    $.evolve({ page: withGithub((state) => toggleCollapsed(state, index)) })
  ),
  ToggledGithubViewed: ViewerDef.update("ToggledGithubViewed", ($, { index }) =>
    $.evolve({ page: withGithub((state) => toggleViewed(state, index)) })
  ),
  ExpandedGithubGap: ViewerDef.update("ExpandedGithubGap", ($, { key, direction, hidden }) =>
    $.evolve({ page: withGithub((state) => expandGap(state, key, direction, hidden)) })
  ),
  ToggledGithubResolved: ViewerDef.update("ToggledGithubResolved", ($, { guid }) =>
    $.evolve({ page: withGithub((state) => toggleShown(state, guid)) })
  ),
  OpenedGithubReply: ViewerDef.update("OpenedGithubReply", ($, { guid }) =>
    $.evolve({ page: withGithub((state) => openReply(state, guid)) }).run(focus(ReplyBox.at(guid)))
  ),
  CancelledGithubReply: ViewerDef.update("CancelledGithubReply", ($, { guid }) =>
    $.evolve({ page: withGithub((state) => closeReply(state, guid)) }).run(focus(ReplyButton.at(guid)))
  )
}
