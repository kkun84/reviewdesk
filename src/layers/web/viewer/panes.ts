import type { Html } from "effect/ui/html"
import { stateOf, type ReviewRun } from "../../../core/review-run.ts"
import { filesWithFindings, type FileFindings } from "../../../core/run-view.ts"
import { FileCode, findingId, linesLabel, PairCode, type Discuss } from "./code-view.ts"
import { Discussion, type ResponseAction } from "./discussion.ts"
import { FixView } from "./fix-view.ts"
import { done } from "./parts.ts"
import { Side } from "./side.ts"
import type { Texts } from "./texts.ts"
import { CopyTarget, isFixCopy, ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const Jump = (h: H, texts: Texts, file: FileFindings) =>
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

const EVENTS = {
  typed: (guid: string, text: string) => ViewerMessage.UpdatedReply({ guid, text }),
  responded: (guid: string, action: ResponseAction) => ViewerMessage.ClickedRespond({ guid, action }),
  enterAuthor: ViewerMessage.ClickedEnterAuthor()
}

const CodePane = (
  h: H,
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

  if (file === undefined) return h.main.class("code-pane").children(h.p.class("empty").children(texts.noFindings))

  return h.main
    .key(`file-${run.guid}-${selected}`)
    .class("code-pane")
    .attrs({ tabindex: "0" })
    .children(
      h.div
        .class("file-head")
        .children(
          h.h2.class("path").children(file.path, file.from === undefined ? "" : h.span.class("from").children(` ← ${file.from}`)),
          Jump(h, texts, file)
        ),
      pair === undefined
        ? file.artifact === undefined
          ? null
          : FileCode(h, texts, run, file.artifact, discuss)
        : PairCode(h, texts, run, pair, discuss)
    )
}

export const Panes = (h: H, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.div
    .class("panes")
    .children(Side(h, texts, run, model.selected), h.lazy(CodePane, texts, run, model.selected, model.author, model.drafts, model.copy))
