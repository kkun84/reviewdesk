import { Icon, requiresAction, ViewerMessage, type H, type ReviewRun, type Texts } from "../kit.ts"
import { fileKey, type FileRow } from "../tree-nav.ts"
import { TreeList } from "../tree-view.ts"
import type { GithubState } from "./state.ts"
import { StatusIcon } from "./status.ts"
import { githubRows } from "./tree.ts"

const FileBadge = (h: H, texts: Texts, row: FileRow) => {
  const findings = row.entry?.file.findings ?? []
  const open = findings.filter((finding) => requiresAction(finding)).length

  return open > 0
    ? h.span.class("gh-counter").children(String(open))
    : h.span.class("gh-done").attrs({ role: "img", "aria-label": texts.addressed }).children(Icon(h, "check"))
}

const RowContent = (h: H, texts: Texts, row: FileRow) =>
  row.entry === undefined
    ? [
        Icon(h, row.expanded ? "chevronDown" : "chevronRight"),
        h.span.class("gh-folder-icon").children(Icon(h, "folder")),
        h.span.class("gh-tree-name").children(row.name)
      ]
    : [
        h.span.class("gh-tree-file-icon").children(Icon(h, "file")),
        h.span.class("gh-tree-name").children(row.name),
        FileBadge(h, texts, row),
        StatusIcon(h, texts, row.entry.file.status)
      ]

const rowClick = (row: FileRow) =>
  row.entry === undefined
    ? ViewerMessage.ClickedTreeFolder({ key: row.key })
    : ViewerMessage.ActivatedTreeFile({ index: row.entry.index, pinned: true })

export const FileTree = (h: H, texts: Texts, run: ReviewRun, state: GithubState) => {
  const rows = githubRows(run, state)
  const current = state.current === null ? null : fileKey(state.current)

  return h.nav
    .class("gh-tree")
    .attrs({ id: "gh-file-tree", "aria-label": texts.github.fileTree })
    .children(
      h.input
        .class("gh-input gh-filter")
        .attrs({ type: "search", "aria-label": texts.github.filter, placeholder: texts.github.filter, autocomplete: "off" })
        .value(state.filter)
        .on("input", ({ value }) => ViewerMessage.FilteredGithubFiles({ text: value })),
      rows.length === 0
        ? h.p.class("gh-muted gh-no-match").attr("role", "status").children(texts.github.noMatch)
        : TreeList(h, rows, {
            label: texts.github.fileTree,
            className: "gh-tree-list",
            focus: state.focus,
            current,
            selected: (row) => row.key === current,
            events: (row) => ({ click: rowClick(row) }),
            content: (row) => h.span.class("gh-tree-row").children(RowContent(h, texts, row))
          })
    )
}
