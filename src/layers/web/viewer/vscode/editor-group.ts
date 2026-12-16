import type { View } from "effect/ui"
import { ActionLabel } from "./action-label.ts"
import { criterionFileText } from "../../../../core/front-matter.ts"
import { ViewerMessage, type H, type Loaded, type Message, type ReviewRun, type Texts } from "../kit.ts"
import { EditorRegion, FileEditor, TextEditor } from "./editor.ts"
import { Overview } from "./overview.ts"
import { OVERVIEW_TAB } from "./state.ts"
import { Breadcrumbs, EditorTabs, tabInfo, type TabInfo } from "./tabs.ts"

const Actions = (h: H, texts: Texts, info: TabInfo | undefined, loaded: Loaded) =>
  h.div
    .class("editor-actions")
    .attrs({ role: "toolbar", "aria-label": texts.vscode.editorActions })
    .children(
      info?.kind === "file" && info.paired
        ? ActionLabel(h, texts.vscode.toggleInline, "diff-single", ViewerMessage.ToggledVscodeDiff(), loaded.vscode.inline)
        : null,
      info === undefined || info.kind === "overview"
        ? null
        : ActionLabel(h, texts.vscode.openOverview, "preview", ViewerMessage.OpenedVscodeTab({ tab: OVERVIEW_TAB, pinned: true }))
    )

const Content = (h: H, texts: Texts, run: ReviewRun, info: TabInfo, loaded: Loaded): View.Children<Message, never> => {
  if (info.kind === "file") return FileEditor(h, texts, run, info.index, loaded)

  if (info.kind === "overview") return [Overview(h, texts, run)]

  const criterion = run.criteria.find((item) => item.id === info.id)

  return criterion === undefined ? [] : [TextEditor(h, texts, run, info.path, criterionFileText(criterion), loaded)]
}

export const EditorPart = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const tab = loaded.vscode.active
  const info = tab === null ? undefined : tabInfo(texts, run, tab)

  return h.div.class("vs-editor-part").children(
    h.section
      .class("editor-group-container active")
      .attr("aria-label", texts.vscode.editorGroup)
      .children(
        h.div.class("title").children(EditorTabs(h, texts, run, loaded), Actions(h, texts, info, loaded)),
        info === undefined || tab === null
          ? h.div.class("editor-group-watermark")
          : [Breadcrumbs(h, texts, info), EditorRegion(h, info.title, tab, Content(h, texts, run, info, loaded))]
      )
  )
}
