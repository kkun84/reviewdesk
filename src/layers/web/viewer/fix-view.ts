import type { Html } from "effect/ui/html"
import { fixDiff, type Fix } from "../../../core/fix.ts"
import { lineSpan, type Finding, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import type { Texts } from "./texts.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

const DiffLine = <M>(h: Html.H<M>, line: string, at: number) =>
  h.span
    .key(`fix-${at}`)
    .class(line.startsWith("+") ? "added" : "removed")
    .children(`${line}\n`)

export const FixView = (h: Html.H<typeof ViewerMessage.Type>, fix: Fix, finding: Finding, run: ReviewRun, texts: Texts, copied: boolean) =>
  h.section
    .class("fix")
    .attr("aria-label", texts.fix)
    .children(
      h.p.class("fix-head").children(texts.fixDescription(fix.description)),
      h.pre
        .class("fix-diff")
        .children(
          fixDiff(artifactContents(run, finding.artifactIndex), lineSpan(finding.region), fix).map((line, at) => DiffLine(h, line, at))
        ),
      h.div.class("actions").children(
        h.button
          .attrs({ type: "button" })
          .on("click", ViewerMessage.ClickedCopy({ target: CopyTarget.Fix({ guid: finding.guid }) }))
          .children(texts.copyFix),
        h.span
          .class("status")
          .attr("role", "status")
          .children(copied ? texts.copied : "")
      )
    )
