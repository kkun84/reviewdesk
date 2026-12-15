import type { Html } from "effect/ui/html"
import { fixDiff } from "../../../core/fix.ts"
import { lineSpan, type Finding, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import type { Texts } from "./texts.ts"

const DiffLine = <M>(h: Html.H<M>, line: string, at: number) =>
  h.span
    .key(`fix-${at}`)
    .class(line.startsWith("+") ? "added" : "removed")
    .children(`${line}\n`)

interface FixEvents<M> {
  readonly copied: boolean
  readonly copy: M
}

export const FixView = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, finding: Finding, events: FixEvents<M>) => {
  const { fix } = finding

  if (fix === undefined) return null

  return h.section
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
        h.button.attrs({ type: "button" }).on("click", events.copy).children(texts.copyFix),
        h.span
          .class("status")
          .attr("role", "status")
          .children(events.copied ? texts.copied : "")
      )
    )
}
