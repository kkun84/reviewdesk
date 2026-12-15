import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { TreeNode } from "../../../core/file-tree.ts"
import { requiresAction, type ReviewRun } from "../../../core/review-run.ts"
import { fileDescription } from "../../../core/run-view.ts"
import { fileTree, type FileEntry } from "./file-list.ts"
import { done } from "./parts.ts"
import { Summary } from "./summary.ts"
import type { Texts } from "./texts.ts"
import { ViewerMessage } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const FileRow = (h: H, texts: Texts, name: string, entry: FileEntry, selected: number | null) =>
  h.li.key(`file-${entry.index}`).children(
    h.button
      .attrs({ type: "button", "aria-current": entry.index === selected ? "true" : undefined })
      .on("click", ViewerMessage.SelectedFile({ index: entry.index }))
      .children(
        h.span.class("file-name").children(name),
        " ",
        h.span.class("count").children(fileDescription(entry.file), done(h, !entry.file.findings.some(requiresAction), texts.addressed))
      )
  )

const Tree = (
  h: H,
  texts: Texts,
  nodes: ReadonlyArray<TreeNode<FileEntry>>,
  selected: number | null
): View.Content<typeof ViewerMessage.Type> =>
  h.ul(
    nodes.map((node) =>
      node.kind === "folder"
        ? h.li.key(`folder-${node.name}`).children(h.span.class("folder-name").children(node.name), Tree(h, texts, node.children, selected))
        : FileRow(h, texts, node.name, node.value, selected)
    )
  )

export const Side = (h: H, texts: Texts, run: ReviewRun, selected: number | null) => {
  const tree = fileTree(run)

  return h.aside.class("side").children(
    Summary(h, texts, run),
    tree.length > 0 &&
      h.nav
        .class("files")
        .attr("aria-label", texts.files)
        .children(h.h2(texts.files), Tree(h, texts, tree, selected))
  )
}
