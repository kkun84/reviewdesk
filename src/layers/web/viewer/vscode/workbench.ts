import type { H, Loaded, ReviewRun, Texts } from "../kit.ts"
import { ActivityBar, StatusBar, TitleBar } from "./chrome.ts"
import { EditorPart } from "./editor-group.ts"
import { Overlays } from "./overlays.ts"
import { Panel } from "./panel.ts"
import { SideBar } from "./side-bar.ts"

export const Workbench = (h: H, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.div
    .class(
      "monaco-workbench",
      model.vscode.drag !== null && "dragging",
      !model.vscode.sidebar && "nosidebar",
      !model.vscode.panel && "nopanel"
    )
    .children(
      TitleBar(h, texts, run, model),
      h.div
        .class("vs-body")
        .children(
          ActivityBar(h, texts, model),
          model.vscode.sidebar ? SideBar(h, texts, run, model) : null,
          h.div.class("vs-main").children(EditorPart(h, texts, run, model), model.vscode.panel ? Panel(h, texts, run, model) : null)
        ),
      StatusBar(h, texts, run, model),
      Overlays(h, texts, run, model),
      h.p.class("sr").attr("id", "vs-move-hint").children(texts.vscode.moveHint)
    )
