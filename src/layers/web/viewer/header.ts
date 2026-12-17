import type { Html } from "effect/ui/html"
import type { ReviewRun } from "../../../core/review-run.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import { Reason } from "./parts.ts"
import type { Texts } from "./texts.ts"
import { AuthorBox, copied, CopyTarget, KeepButton, OpenAnotherButton, Title, ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const CopyFailed = (h: H, texts: Texts, model: Loaded) =>
  model.copy?.result === "failed" &&
  h.div
    .class("notice")
    .children(
      h.p.attr("role", "alert").children(texts.copyFailed),
      h.label(
        CopyTarget.match(model.copy.target, { Result: () => texts.resultText, Table: () => texts.tableText, Fix: () => texts.fixText }),
        h.textarea.attrs({ rows: "6", readonly: "" }).value(copied(model.text, model.copy.target))
      )
    )

const Discard = (h: H, texts: Texts) =>
  h.div
    .class("notice confirm")
    .children(
      h.p.attr("role", "alert").children(texts.discardQuestion),
      h.div
        .class("actions")
        .children(
          h.button.class("danger").attrs({ type: "button" }).on("click", ViewerMessage.ClickedDiscard()).children(texts.discard),
          h.button.ref(KeepButton).attrs({ type: "button" }).on("click", ViewerMessage.ClickedKeep()).children(texts.keep)
        )
    )

const copyButton = (h: H, target: typeof CopyTarget.Type, label: string, primary: boolean) =>
  h.button
    .class(primary && "primary")
    .attrs({ type: "button" })
    .on("click", ViewerMessage.ClickedCopy({ target }))
    .children(label)

export const TopBar = (h: H, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.header.class("top").children(
    h.div.class("bar").children(
      h.h1.ref(Title).attrs({ tabindex: "-1" }).children(subjectLabel(run)),
      h.label.class("author").children(
        texts.author,
        h.input
          .ref(AuthorBox)
          .attrs({ type: "text", autocomplete: "name" })
          .value(model.author)
          .on("input", ({ value }) => ViewerMessage.UpdatedAuthor({ name: value }))
      ),
      h.div.class("actions").children(
        copyButton(h, CopyTarget.Result(), texts.copy, model.unsaved),
        copyButton(h, CopyTarget.Table(), texts.copyTable, false),
        h.button
          .ref(OpenAnotherButton)
          .attrs({ type: "button" })
          .on("click", ViewerMessage.ClickedOpenAnother())
          .children(texts.openAnother),
        h.span
          .class("status")
          .attr("role", "status")
          .children(model.copy?.result === "copied" && !CopyTarget.is("Fix")(model.copy.target) ? texts.copied : "")
      )
    ),
    model.discarding && Discard(h, texts),
    model.failure !== null && h.p.class("notice").attr("role", "alert").children(texts.respondFailed, Reason(h, model.failure)),
    model.unsaved && !model.discarding && h.p.class("notice").attr("role", "status").children(texts.notSaved),
    CopyFailed(h, texts, model)
  )
