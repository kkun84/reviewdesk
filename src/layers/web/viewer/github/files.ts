import { diffStat, fileCode, type FileCode } from "../file-code.ts"
import type { FileEntry } from "../file-list.ts"
import { FileHeading, Icon, ViewerMessage, type H, type Loaded, type ReviewRun, type Texts } from "../kit.ts"
import { DiffTable, Threads } from "./diff.ts"
import { FileTree } from "./file-tree.ts"
import { StatusIcon } from "./status.ts"
import { orderedFiles } from "./tree.ts"

const DiffStat = (h: H, code: FileCode) => {
  const stat = diffStat(code.rows)

  return h.span
    .class("gh-diffstat")
    .children(h.span.class("gh-plus").children(`+${stat.added}`), " ", h.span.class("gh-minus").children(`−${stat.removed}`))
}

const FileHeader = (h: H, texts: Texts, entry: FileEntry, code: FileCode, loaded: Loaded) => {
  const { file, index } = entry
  const state = loaded.github
  const collapsed = state.collapsed.includes(index)
  const viewed = state.viewed.includes(index)

  return h.div.class("gh-file-header").children(
    h.button
      .class("gh-icon-btn")
      .attrs({
        type: "button",
        "aria-expanded": collapsed ? "false" : "true",
        "aria-controls": `gh-file-body-${index}`,
        "aria-label": texts.github.toggleFile(file.path)
      })
      .on("click", ViewerMessage.ToggledGithubFile({ index }))
      .children(Icon(h, collapsed ? "chevronRight" : "chevronDown")),
    code.paired ? DiffStat(h, code) : null,
    h.h2
      .ref(FileHeading.at(index))
      .class("gh-file-title")
      .attrs({ id: `gh-file-title-${index}`, tabindex: "-1" })
      .children(file.path, file.from === undefined ? "" : h.span.class("gh-muted").children(` ← ${file.from}`)),
    StatusIcon(h, texts, file.status),
    h.label
      .class("gh-viewed", viewed && "checked")
      .children(
        h.input.attrs({ type: "checkbox" }).checked(viewed).on("change", ViewerMessage.ToggledGithubViewed({ index })),
        texts.github.viewed
      )
  )
}

const FileSection = (h: H, texts: Texts, run: ReviewRun, entry: FileEntry, loaded: Loaded) => {
  const { index } = entry
  const code = fileCode(run, entry.file)
  const outside = code.placed.filter((item) => item.outOfRange)

  return h.section
    .key(`file-${index}`)
    .class("gh-file", loaded.github.current === index && "gh-file-current")
    .attrs({ id: `diff-${index}`, "aria-labelledby": `gh-file-title-${index}` })
    .children(
      FileHeader(h, texts, entry, code, loaded),
      loaded.github.collapsed.includes(index)
        ? null
        : h.div
            .class("gh-file-body")
            .attr("id", `gh-file-body-${index}`)
            .children(outside.length === 0 ? null : Threads(h, texts, run, outside, loaded), DiffTable(h, texts, run, code, index, loaded))
    )
}

export const FilesTab = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const state = loaded.github
  const files = orderedFiles(run)

  return h.div.class("gh-files").children(
    h.div.class("gh-files-toolbar").children(
      h.button
        .class("gh-icon-btn")
        .attrs({
          type: "button",
          "aria-expanded": state.tree ? "true" : "false",
          "aria-controls": "gh-file-tree",
          "aria-label": texts.github.toggleTree
        })
        .on("click", ViewerMessage.ToggledGithubTree())
        .children(Icon(h, "sideBar")),
      h.span.class("gh-viewed-progress").children(texts.github.viewedProgress(state.viewed.length, files.length))
    ),
    h.div
      .class("gh-files-layout", !state.tree && "gh-no-tree")
      .children(
        state.tree ? FileTree(h, texts, run, state) : null,
        h.div.class("gh-diffs").children(files.map((entry) => FileSection(h, texts, run, entry, loaded)))
      )
  )
}
