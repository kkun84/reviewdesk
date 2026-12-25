import type { Html } from "effect/ui/html"
import { stateOf } from "../../../core/review-run.ts"
import { originOf, type FileFindings } from "../../../core/run-view.ts"
import { layoutOf } from "./code-layout.ts"
import { CodeTable } from "./code-view.ts"
import { findingId, FindingView, linesLabel } from "./finding-view.ts"
import { done } from "./parts.ts"
import { Side } from "./side.ts"
import type { Texts } from "./texts.ts"
import { FoldButton, ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const FileHead = (h: H, { document, findings }: FileFindings, texts: Texts) => {
  const origin = originOf(document)

  return h.div.class("file-head").children(
    h.h2.class("path").children(document.current.path, origin === undefined ? "" : h.span.class("from").children(` ← ${origin}`)),
    h.ol
      .class("jump")
      .attr("aria-label", texts.jump)
      .children(
        findings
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
}

const FOLD_ICON = "M4.5 1 8 4.5 11.5 1m-7 10L8 7.5l3.5 3.5"

const UNFOLD_ICON = "M4.5 4.5 8 1l3.5 3.5m-7 3L8 11l3.5-3.5"

const FoldToggle = (h: H, fold: string, texts: Texts, lineCount: number, opened: boolean) =>
  h.button
    .key(fold)
    .ref(FoldButton.at(fold))
    .class(opened ? "fold" : "unfold")
    .attrs({ type: "button", "aria-expanded": opened ? "true" : "false", title: opened ? texts.fold : undefined })
    .on("click", ViewerMessage.ToggledFold({ fold }))
    .children(
      h.svg
        .attrs({ viewBox: "0 0 16 12", width: "16", height: "12", "aria-hidden": "true" })
        .children(h.path.attr("d", opened ? FOLD_ICON : UNFOLD_ICON)),
      opened ? h.span.class("sr").children(texts.fold) : texts.hiddenLines(lineCount)
    )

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
