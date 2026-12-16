import { ActionLabel } from "./action-label.ts"
import { AuthorField, chooseSkin } from "../header.ts"
import { subjectLabel, Title, ViewerMessage, type H, type Loaded, type ReviewRun, type Texts } from "../kit.ts"
import { SkinSwitcher } from "../skin.ts"
import { Codicon } from "./icon.ts"

export const TitleBar = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const state = loaded.vscode

  return h.header.class("vs-titlebar").children(
    h.div.class("vs-titlebar-left").children(h.span.class("vs-window-appicon").children(Codicon(h, "checklist"))),
    h.h1.ref(Title).class("vs-window-title").attrs({ tabindex: "-1" }).children(subjectLabel(run)),
    h.div.class("vs-titlebar-right").children(
      AuthorField(h, texts, loaded),
      h.div
        .class("vs-layout-controls")
        .attrs({ role: "toolbar", "aria-label": texts.vscode.layoutControls })
        .children(
          ActionLabel(
            h,
            texts.vscode.toggleSideBar,
            state.sidebar ? "layout-sidebar-left" : "layout-sidebar-left-off",
            ViewerMessage.ToggledVscodeSidebar(),
            state.sidebar
          ),
          ActionLabel(
            h,
            texts.vscode.togglePanel,
            state.panel ? "layout-panel" : "layout-panel-off",
            ViewerMessage.ToggledVscodePanel(),
            state.panel
          )
        ),
      SkinSwitcher(h, texts.skin, "vscode", chooseSkin)
    )
  )
}
