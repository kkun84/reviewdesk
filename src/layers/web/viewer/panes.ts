import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { buildTree, type TreeNode } from "../../../core/file-tree.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { fileDescription, filesWithFindings, type FileFindings } from "../../../core/run-view.ts"
import { FileCode, PairCode, type Discuss } from "./code-view.ts"
import { Discussion, type ResponseAction } from "./discussion.ts"
import { FixView } from "./fix-view.ts"
import type { Texts } from "./texts.ts"
import { CopyTarget, isFixCopy, ViewerMessage, type Loaded } from "./viewer-model.ts"

interface FileEntry {
  readonly file: FileFindings
  readonly index: number
}

const Tree = (
  h: Html.H<typeof ViewerMessage.Type>,
  nodes: ReadonlyArray<TreeNode<FileEntry>>,
  selected: number | null
): View.Content<typeof ViewerMessage.Type> =>
  h.ul(
    nodes.map((node) =>
      node.kind === "folder"
        ? h.li
            .key(`folder-${node.name}`)
            .class("folder")
            .children(h.span.class("folder-name").children(node.name), Tree(h, node.children, selected))
        : h.li.key(`file-${node.value.index}`).children(
            h.button
              .attrs({ type: "button" })
              .attr("aria-current", node.value.index === selected ? "true" : "false")
              .on("click", ViewerMessage.SelectedFile({ index: node.value.index }))
              .children(h.span.class("file-name").children(node.name), h.span.class("count").children(fileDescription(node.value.file)))
          )
    )
  )

const EVENTS = {
  typed: (guid: string, text: string) => ViewerMessage.UpdatedReply({ guid, text }),
  responded: (guid: string, action: ResponseAction) => ViewerMessage.ClickedRespond({ guid, action })
}

const CodePane = (
  h: Html.H<typeof ViewerMessage.Type>,
  texts: Texts,
  run: ReviewRun,
  selected: number | null,
  author: string,
  drafts: Readonly<Record<string, string>>,
  copy: Loaded["copy"]
) => {
  const file = selected === null ? undefined : filesWithFindings(run)[selected]
  const pair = file?.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]

  const discuss: Discuss<typeof ViewerMessage.Type> = (finding) =>
    h.div.children(
      FixView(h, texts, run, finding, {
        copied: copy?.result === "copied" && isFixCopy(copy.target, finding.guid),
        copy: ViewerMessage.ClickedCopy({ target: CopyTarget.Fix({ guid: finding.guid }) })
      }),
      Discussion(h, texts, finding, { author, text: drafts[finding.guid] ?? "" }, EVENTS)
    )

  if (file === undefined)
    return h.section
      .class("code-pane")
      .children(h.p.class("hint").children(run.findings.length === 0 ? texts.noFindings : texts.chooseFromList))

  return h.section
    .class("code-pane")
    .children(
      h.h2.class("path").children(file.path, file.from === undefined ? "" : h.span.class("from").children(` ← ${file.from}`)),
      pair === undefined
        ? file.artifact === undefined
          ? null
          : FileCode(h, texts, run, file.artifact, discuss)
        : PairCode(h, texts, run, pair, discuss)
    )
}

export const Panes = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.div.class("panes").children(
    h.nav
      .class("files")
      .attr("aria-label", texts.files)
      .children(
        h.h2(texts.files),
        Tree(h, buildTree(filesWithFindings(run).map((file, index) => ({ path: file.path, value: { file, index } }))), model.selected)
      ),
    h.lazy(CodePane, texts, run, model.selected, model.author, model.drafts, model.copy)
  )
