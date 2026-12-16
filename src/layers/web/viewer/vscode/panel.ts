import { ActionLabel } from "./action-label.ts"
import {
  filesWithFindings,
  lineSpan,
  stateOf,
  ViewerMessage,
  type Finding,
  type H,
  type Loaded,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { fromNow } from "./from-now.ts"
import { Codicon, FileIcon } from "./icon.ts"
import { PANEL_TABS, type PanelTab } from "./state.ts"

const matches = (run: ReviewRun, finding: Finding, filter: string): boolean => {
  const query = filter.trim().toLowerCase()

  return (
    query === "" ||
    [run.tool.name, finding.message, ...finding.replies.flatMap((reply) => [reply.author.name, reply.text])].some((text) =>
      text.toLowerCase().includes(query)
    )
  )
}

const timeOf = (texts: Texts, time: string, now: string | null): string =>
  now === null ? new Date(time).toLocaleString(texts.language) : fromNow(time, now, texts.language)

const ThreadRows = (h: H, texts: Texts, run: ReviewRun, finding: Finding, file: number, now: string | null) => {
  const span = lineSpan(finding.region)
  const open = stateOf(finding) === "open"
  const last = finding.replies.at(-1)

  return [
    h.li
      .key(finding.guid)
      .class("vs-comment-thread")
      .children(
        h.button
          .class("vs-comment-row")
          .attrs({ type: "button" })
          .on("click", ViewerMessage.RevealedVscodeThread({ guid: finding.guid, file }))
          .children(
            h.span
              .class("icon", open ? "unresolved" : "resolved")
              .attrs({ role: "img", "aria-label": texts.state[stateOf(finding)] })
              .children(Codicon(h, open ? "comment-unresolved" : "comment")),
            h.span.class("user").children(run.tool.name),
            h.span.class("timestamp").children(timeOf(texts, run.endTime, now)),
            h.span.class("separator").children("·"),
            h.span.class("text").children(finding.message.split("\n")[0] ?? ""),
            h.span.class("range").children(texts.vscode.lineLabel(span.startLine, span.endLine))
          )
      ),
    last === undefined
      ? null
      : h.li
          .key(`${finding.guid}-replies`)
          .class("vs-comment-replies")
          .children(
            Codicon(h, "reply"),
            h.span.class("count").children(texts.vscode.replies(finding.replies.length)),
            h.span.class("last").children(`${texts.vscode.lastReplyFrom(last.author.name)} · ${timeOf(texts, last.time, now)}`)
          )
  ]
}

const Comments = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const files = filesWithFindings(run)
    .map((file, index) => ({ file, index, shown: file.findings.filter((finding) => matches(run, finding, loaded.vscode.filter)) }))
    .filter((entry) => entry.shown.length > 0)

  if (files.length === 0) return h.p.class("vs-panel-message").children(texts.vscode.noComments)

  return h.ul.class("vs-comments-tree").children(
    files.map(({ file, index, shown }) => {
      const folded = loaded.vscode.foldedFiles.includes(index)
      const slash = file.path.lastIndexOf("/")

      return h.li
        .key(`file-${index}`)
        .class("vs-resource")
        .children(
          h.button
            .class("vs-resource-row")
            .attrs({ type: "button", "aria-expanded": folded ? "false" : "true" })
            .on("click", ViewerMessage.ToggledVscodeCommentFile({ file: index }))
            .children(
              Codicon(h, folded ? "chevron-right" : "chevron-down", "twistie"),
              FileIcon(h, file.path),
              h.span.class("name").children(file.path.slice(slash + 1)),
              h.span
                .class("label-description")
                .children(`\\files${slash === -1 ? "" : `\\${file.path.slice(0, slash).replaceAll("/", "\\")}`}`)
            ),
          folded
            ? null
            : h.ul(
                shown
                  .toSorted((left, right) => left.region.startLine - right.region.startLine)
                  .flatMap((finding) => ThreadRows(h, texts, run, finding, index, loaded.vscode.now))
              )
        )
    })
  )
}

const Body = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded, tab: PanelTab) => {
  if (tab === "comments") return Comments(h, texts, run, loaded)

  if (tab === "problems") return h.p.class("vs-panel-message").children(texts.vscode.noProblems)

  return tab === "ports" ? h.p.class("vs-panel-message").children(texts.vscode.noPorts) : null
}

export const Panel = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const tab = loaded.vscode.panelTab
  const unresolved = run.findings.filter((finding) => stateOf(finding) === "open").length

  return h.section
    .class("vs-panel")
    .attr("aria-label", texts.vscode.panelTitle)
    .children(
      h.div.class("vs-panel-title").children(
        h.div
          .class("vs-panel-switcher")
          .attrs({ role: "tablist", "aria-label": texts.vscode.panelTitle })
          .children(
            PANEL_TABS.map((item) =>
              h.button
                .key(item)
                .class("vs-panel-tab", item === tab && "checked")
                .attrs({ type: "button", role: "tab", "aria-selected": item === tab ? "true" : "false", "aria-controls": "vs-panel-body" })
                .on("click", ViewerMessage.SwitchedVscodePanel({ tab: item }))
                .children(
                  texts.vscode.panelTabs[item],
                  item === "comments" && unresolved > 0 ? h.span.class("badge").children(String(unresolved)) : null
                )
            )
          ),
        h.div.class("vs-panel-actions").children(
          tab === "comments"
            ? h.label.class("vs-panel-filter").children(
                h.input
                  .attrs({ type: "search", "aria-label": texts.vscode.filter, placeholder: texts.vscode.filter, autocomplete: "off" })
                  .value(loaded.vscode.filter)
                  .on("input", ({ value }) => ViewerMessage.FilteredVscodeComments({ text: value })),
                Codicon(h, "filter")
              )
            : null,
          tab === "comments" ? ActionLabel(h, texts.vscode.collapseAll, "collapse-all", ViewerMessage.CollapsedVscodeComments()) : null,
          ActionLabel(h, texts.vscode.hidePanel, "close", ViewerMessage.ToggledVscodePanel())
        )
      ),
      h.div
        .class("vs-panel-body")
        .attrs({ id: "vs-panel-body", role: "tabpanel" })
        .children(Body(h, texts, run, loaded, tab))
    )
}
