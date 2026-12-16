import { openCount } from "../../../../core/replies.ts"
import {
  fileDescription,
  filesWithFindings,
  requiresAction,
  subjectLabel,
  ViewerMessage,
  type H,
  type Loaded,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { fileKey, type FileRow } from "../tree-nav.ts"
import { TreeList, type RowEvents } from "../tree-view.ts"
import { Codicon, FileIcon, type CodiconName } from "./icon.ts"
import { activeTab, OVERVIEW_TAB, type VscodeState } from "./state.ts"
import { RUN_KEY, vscodeRows } from "./tree.ts"

const runDescription = (texts: Texts, run: ReviewRun): string =>
  [
    ...(run.successful ? [] : [texts.vscode.overview.stopped]),
    ...(run.findings.length === 0
      ? [texts.vscode.overview.noFindings, subjectLabel(run)]
      : [texts.needAction(openCount(run)), subjectLabel(run), texts.counts(run.findings.length, filesWithFindings(run).length)])
  ].join(" · ")

const runIcon = (run: ReviewRun): readonly [CodiconName, string] => {
  if (!run.successful) return ["warning", "vs-icon-warning"]

  return run.findings.some((finding) => requiresAction(finding)) ? ["checklist", ""] : ["pass", "vs-icon-passed"]
}

const Guides = (h: H, row: FileRow) =>
  h.span.class("monaco-tl-indent").children(Array.from({ length: row.depth }, (_, at) => h.span.key(`guide-${at}`).class("indent-guide")))

const Twistie = (h: H, row: FileRow) =>
  h.span
    .class("monaco-tl-twistie", row.folder && "collapsible")
    .on("click", row.folder ? ViewerMessage.ClickedTreeFolder({ key: row.key }) : ViewerMessage.ClosedVscodeMenu())
    .children(row.folder ? Codicon(h, row.expanded ? "chevron-down" : "chevron-right") : null)

const RowIcon = (h: H, run: ReviewRun, row: FileRow) => {
  if (row.key === RUN_KEY) {
    const [icon, tone] = runIcon(run)

    return Codicon(h, icon, `vs-row-icon ${tone}`)
  }

  return row.entry === undefined ? Codicon(h, "folder", "vs-row-icon") : FileIcon(h, row.entry.file.path)
}

const description = (texts: Texts, run: ReviewRun, row: FileRow): string => {
  if (row.key === RUN_KEY) return runDescription(texts, run)

  return row.entry === undefined ? "" : fileDescription(row.entry.file)
}

const RowContent = (h: H, texts: Texts, run: ReviewRun, row: FileRow) =>
  h.span
    .class("monaco-tl-row")
    .children(
      Guides(h, row),
      Twistie(h, row),
      h.span
        .class("monaco-icon-label")
        .children(
          RowIcon(h, run, row),
          h.span.class("label-name").children(row.name),
          h.span.class("label-description").children(description(texts, run, row))
        )
    )

const rowEvents = (row: FileRow): RowEvents => {
  if (row.key === RUN_KEY) {
    return {
      click: ViewerMessage.OpenedVscodeTab({ tab: OVERVIEW_TAB, pinned: false }),
      contextmenu: (x: number, y: number) => ViewerMessage.OpenedVscodeMenu({ kind: "run", x, y })
    }
  }

  return row.entry === undefined
    ? { click: ViewerMessage.ClickedTreeFolder({ key: row.key }) }
    : {
        click: ViewerMessage.ActivatedTreeFile({ index: row.entry.index, pinned: false }),
        dblclick: ViewerMessage.ActivatedTreeFile({ index: row.entry.index, pinned: true })
      }
}

const History = (h: H, texts: Texts, run: ReviewRun, state: VscodeState) => {
  const tab = activeTab(state)
  const current = tab?.startsWith("file-") === true ? fileKey(Number(tab.slice("file-".length))) : null

  return TreeList(h, vscodeRows(run, state), {
    label: texts.vscode.history,
    className: "monaco-list vs-tree",
    focus: state.focus,
    current,
    selected: (row) => row.key === current || (row.key === RUN_KEY && tab === OVERVIEW_TAB),
    events: rowEvents,
    content: (row) => RowContent(h, texts, run, row)
  })
}

export const SideBar = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) =>
  h.aside
    .class("vs-sidebar")
    .attr("aria-labelledby", "vs-sidebar-title")
    .children(
      h.div.class("vs-composite-title").children(
        h.h2.attr("id", "vs-sidebar-title").children(texts.vscode.sideBarTitle),
        h.div
          .class("vs-title-actions")
          .attrs({ role: "toolbar", "aria-label": texts.vscode.viewActions })
          .children(
            h.button
              .class("vs-action-label")
              .attrs({ type: "button", "aria-label": texts.vscode.openSettings, title: texts.vscode.openSettings })
              .on("click", ViewerMessage.OpenedVscodeSettings())
              .children(Codicon(h, "gear")),
            h.button
              .class("vs-action-label")
              .attrs({ type: "button", "aria-label": texts.vscode.collapseAll, title: texts.vscode.collapseAll })
              .on("click", ViewerMessage.CollapsedVscodeTree())
              .children(Codicon(h, "collapse-all"))
          )
      ),
      History(h, texts, run, loaded.vscode)
    )
