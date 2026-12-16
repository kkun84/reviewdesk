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
        : ActionLabel(h, texts.vscode.openOverview, "preview", ViewerMessage.OpenedVscodeTab({ tab: OVERVIEW_TAB, pinned: true })),
      info === undefined ? null : ActionLabel(h, texts.vscode.splitEditor, "split-horizontal", ViewerMessage.SplitVscodeEditor()),
      ActionLabel(h, texts.vscode.menubar.file, "ellipsis", ViewerMessage.OpenedVscodeMenu({ kind: "file", x: 0, y: 0 }))
    )

const Content = (h: H, texts: Texts, run: ReviewRun, info: TabInfo, loaded: Loaded, group: number): View.Children<Message, never> => {
  if (info.kind === "file") return FileEditor(h, texts, run, info.index, loaded, group)

  if (info.kind === "overview") return [Overview(h, texts, run)]

  const criterion = run.criteria.find((item) => item.id === info.id)

  return criterion === undefined ? [] : [TextEditor(h, texts, run, info.path, criterionFileText(criterion), loaded, group)]
}

const Group = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded, group: number) => {
  const tab = loaded.vscode.groups[group]?.active ?? null
  const info = tab === null ? undefined : tabInfo(texts, run, tab)

  return h.section
    .key(`group-${group}`)
    .class("editor-group-container", loaded.vscode.group === group && "active")
    .attr("aria-label", texts.vscode.editorGroup(group + 1))
    .on("focusin", ViewerMessage.FocusedVscodeGroup({ group }))
    .children(
      h.div.class("title").children(EditorTabs(h, texts, run, loaded, group), Actions(h, texts, info, loaded)),
      info === undefined || tab === null
        ? h.div.class("editor-group-watermark")
        : [Breadcrumbs(h, texts, info), EditorRegion(h, info.title, group, tab, Content(h, texts, run, info, loaded, group))]
    )
}

export const EditorPart = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) =>
  h.div
    .class("vs-editor-part", loaded.vscode.groups.length > 1 && "split")
    .children(loaded.vscode.groups.map((_, group) => Group(h, texts, run, loaded, group)))
