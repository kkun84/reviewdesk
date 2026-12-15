import type { Html } from "effect/ui/html"
import { openCount } from "../../../core/replies.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { runOverview } from "../../../core/run-overview.ts"
import { localTimeLabel } from "../../../core/local-time.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import type { Texts } from "./texts.ts"
import { copied, CopyTarget, ViewerMessage, type Loaded } from "./viewer-model.ts"

export const Summary = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, run: ReviewRun) => {
  const overview = runOverview(run)

  return h.section
    .class("summary")
    .children(
      h.p
        .class("facts")
        .children(
          [
            localTimeLabel(new Date(overview.startTime)),
            texts.kind[overview.kind],
            texts.counts(overview.findings, overview.files.length),
            texts.open(openCount(run)),
            ...(overview.successful ? [] : [texts.stopped])
          ].join(" · ")
        ),
      h.details.children(
        h.summary(texts.criteria),
        h.ul(
          overview.criteria.map((criterion) =>
            h.li.key(criterion.id).children(criterion.title, criterion.completed ? "" : ` ${texts.notFinished}`)
          )
        )
      )
    )
}

export const CopyFailed = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Loaded) =>
  model.copy?.result === "failed" &&
  h.div
    .class("copy-failed")
    .children(
      h.p.attr("role", "alert").children(texts.copyFailed),
      h.label(
        CopyTarget.match(model.copy.target, { Result: () => texts.resultText, Table: () => texts.tableText, Fix: () => texts.fixText }),
        h.textarea.attrs({ rows: "6", readonly: "" }).value(copied(model.text, model.copy.target))
      )
    )

export const Toolbar = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.header.class("toolbar").children(
    h.h1.children(subjectLabel(run)),
    h.label.class("author").children(
      texts.author,
      h.input
        .attrs({ type: "text", autocomplete: "name" })
        .value(model.author)
        .on("input", ({ value }) => ViewerMessage.UpdatedAuthor({ name: value }))
    ),
    h.button
      .attrs({ type: "button" })
      .on("click", ViewerMessage.ClickedCopy({ target: CopyTarget.Result() }))
      .children(texts.copy),
    h.button
      .attrs({ type: "button" })
      .on("click", ViewerMessage.ClickedCopy({ target: CopyTarget.Table() }))
      .children(texts.copyTable),
    h.button.attrs({ type: "button" }).on("click", ViewerMessage.ClickedOpenAnother()).children(texts.openAnother),
    model.copy?.result === "copied" && !CopyTarget.is("Fix")(model.copy.target) && h.span.attr("role", "status").children(texts.copied)
  )
