import { Head } from "effect/ui"
import { TEXTS } from "./texts.ts"
import { COMMON_UPDATE } from "./update-common.ts"
import { GITHUB_UPDATE } from "./update-github.ts"
import { TREE_UPDATE } from "./update-tree.ts"
import { VSCODE_UPDATE, vscodeSubscriptions } from "./update-vscode.ts"
import { LeaveGuard, pageTitle } from "./viewer-commands.ts"
import { ViewerDef } from "./viewer-def.ts"
import { EMPTY, hasUnsaved, isLoaded } from "./viewer-model.ts"
import { ViewerView } from "./viewer-view.ts"

export const Viewer = ViewerDef.make({
  init: ($) => ({ skin: $.props.skin, page: EMPTY }),
  update: { ...COMMON_UPDATE, ...TREE_UPDATE, ...GITHUB_UPDATE, ...VSCODE_UPDATE },
  subscriptions: ({ model }) => [
    isLoaded(model.page) && hasUnsaved(model.page) && LeaveGuard,
    ...(model.skin === "vscode" ? vscodeSubscriptions(model.page) : [])
  ],
  head: ({ model, props }) => [Head.title(pageTitle(TEXTS[props.language], model.page))],
  view: (h, model) => ViewerView(h, TEXTS[h.props.language], model.skin, model.page)
})
