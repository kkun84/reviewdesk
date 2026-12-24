import type { Html } from "effect/ui/html"
import { stateOf } from "../../../core/review-run.ts"
import type { FileFindings } from "../../../core/run-view.ts"
import { layoutOf } from "./code-layout.ts"
import { CodeTable } from "./code-view.ts"
import { findingId, FindingView, linesLabel } from "./finding-view.ts"
import { done } from "./parts.ts"
import { Side } from "./side.ts"
import type { Texts } from "./texts.ts"
import { ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const FileHead = (h: H, file: FileFindings, texts: Texts) =>
  h.div.class("file-head").children(
    h.h2.class("path").children(file.path, file.from === undefined ? "" : h.span.class("from").children(` ← ${file.from}`)),
    h.ol
      .class("jump")
      .attr("aria-label", texts.jump)
      .children(
        file.findings
          .toSorted((left, right) => left.region.startLine - right.region.startLine)
          .map((finding) => {
            const state = stateOf(finding)

            return h.li.key(finding.guid).children(
              h.a
                .attr("href", `#${findingId(finding.guid)}`)
                .class(`level-${finding.level}`, state !== "open" && "closed")
                .children(linesLabel(texts, finding), " ", texts.level[finding.level], done(h, state !== "open", texts.state[state]))
            )
          })
      )
  )

const FoldToggle = (h: H, fold: string, texts: Texts, lineCount: number, opened: boolean) =>
  h.button
    .class("fold")
    .attrs({ type: "button", "aria-expanded": opened ? "true" : "false" })
    .on("click", ViewerMessage.ToggledFold({ fold }))
    .children(opened ? texts.fold : texts.hiddenLines(lineCount))

const CodePane = (h: H, texts: Texts, model: Loaded) => {
  const {
    selected,
    shown: { run }
  } = model

  const layout = selected === null ? undefined : layoutOf(run, selected)

  if (layout === undefined) return h.main.class("code-pane").children(h.p.class("empty").children(texts.noFindings))

  const table = CodeTable(h, texts, layout, {
    finding: (placed) => FindingView(h, placed, texts, model),
    fold: (name, lineCount) => {
      const fold = `${selected}-${name}`
      const opened = model.unfolded.includes(fold)

      return { opened, toggle: h.lazy(FoldToggle, fold, texts, lineCount, opened) }
    }
  })

  return h.main
    .key(`file-${run.guid}-${selected}`)
    .class("code-pane")
    .attrs({ tabindex: "0" })
    .children(
      h.lazy(FileHead, layout.file, texts),
      layout.comparison === "skipped" ? h.div.children(h.p.class("notice skipped").children(texts.comparisonSkipped), table) : table
    )
}

export const Panes = (h: H, texts: Texts, model: Loaded) =>
  h.div.class("panes").children(h.lazy(Side, model.shown.run, texts, model.selected), CodePane(h, texts, model))
