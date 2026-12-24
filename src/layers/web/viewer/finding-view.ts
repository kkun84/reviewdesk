import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { lineSpan, stateOf, type Finding, type ReviewRun } from "../../../core/review-run.ts"
import type { PlacedFinding } from "../../../core/run-view.ts"
import { Discussion, type ResponseAction } from "./discussion.ts"
import { FixView } from "./fix-view.ts"
import type { Texts } from "./texts.ts"
import { isFixCopy, ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const EVENTS = {
  typed: (guid: string, text: string) => ViewerMessage.UpdatedReply({ guid, text }),
  responded: (guid: string, action: ResponseAction) => ViewerMessage.ClickedRespond({ guid, action }),
  enterAuthor: ViewerMessage.ClickedEnterAuthor()
}

export const findingId = (guid: string): string => `finding-${guid}`

export const linesLabel = (texts: Texts, finding: Finding): string => {
  const span = lineSpan(finding.region)

  return texts.lines(span.startLine, span.endLine)
}

const Card = (
  h: H,
  placed: PlacedFinding,
  texts: Texts,
  author: string,
  text: string,
  fix: View.Node<typeof ViewerMessage.Type> | null
) => {
  const { finding } = placed
  const state = stateOf(finding)

  return h.article
    .key(finding.guid)
    .attr("id", findingId(finding.guid))
    .class(`finding level-${finding.level}`, state !== "open" && "closed")
    .children(
      h.header
        .class("finding-head")
        .children(
          h.h3.children(
            h.span.class("level").children(texts.level[finding.level]),
            ...(placed.rule === undefined ? [] : [" ", placed.rule])
          ),
          " ",
          h.span.class("where").children(linesLabel(texts, finding)),
          " ",
          h.span.class(`state state-${state}`).children(texts.state[state])
        ),
      h.p.class("message").children(finding.message),
      h.div.children(fix, Discussion(h, texts, finding, { author, text }, EVENTS))
    )
}

export const FindingView = (h: H, placed: PlacedFinding, run: ReviewRun, texts: Texts, { author, drafts, copy }: Loaded) => {
  const { finding } = placed
  const copied = copy?.result === "copied" && isFixCopy(copy.target, finding.guid)
  const fix = finding.fix === undefined ? null : h.lazy(FixView, finding.fix, finding, run, texts, copied)

  return h.lazy(Card, placed, texts, author, drafts[finding.guid] ?? "", fix)
}
