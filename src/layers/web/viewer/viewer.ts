import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { CopyFailed, Summary, Toolbar } from "./header.ts"
import { Panes } from "./panes.ts"
import { parseOnce } from "./parse-once.ts"
import { Language, TEXTS, type Texts } from "./texts.ts"
import {
  canRespondTo,
  copied,
  CopyTarget,
  CopyText,
  isEmpty,
  isLoaded,
  load,
  onLoaded,
  respond,
  StampReply,
  ViewerMessage,
  ViewerModel,
  type Loaded,
  type Model
} from "./viewer-model.ts"

const Start = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Extract<Model, { readonly _tag: "Empty" }>) =>
  h.main.class("start").children(
    h.h1(texts.title),
    h.p(texts.intro),
    h.form
      .class("paste")
      .on("submit", ViewerMessage.SubmittedPaste())
      .children(
        h.label(
          texts.pasteLabel,
          h.textarea
            .attrs({ rows: "8", spellcheck: "false" })
            .value(model.pasted)
            .on("input", ({ value }) => ViewerMessage.UpdatedPaste({ text: value }))
        ),
        h.button
          .attrs({ type: "submit" })
          .disabled(model.pasted.trim() === "")
          .children(texts.showPasted)
      ),
    model.invalid !== null && h.p.attr("role", "alert").children(texts.invalid(model.invalid))
  )

const Review = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Loaded) => {
  const parsed = parseOnce(model.text)

  if (!parsed.ok) return h.p.attr("role", "alert").children(texts.invalid(parsed.reason))

  const { run } = parsed

  return h.div
    .class("result")
    .children(
      Toolbar(h, texts, run, model),
      CopyFailed(h, texts, model),
      model.failure !== null && h.p.class("notice").attr("role", "alert").children(texts.respondFailed(model.failure)),
      model.unsaved && h.p.class("notice").children(texts.notSaved),
      Summary(h, texts, run),
      Panes(h, texts, run, model)
    )
}

export const Viewer = Html.component({
  name: "SwarmReviewViewer",
  props: Schema.Struct({ language: Language }),
  model: ViewerModel,
  message: ViewerMessage
}).make({
  init: () => ViewerModel.Empty({ pasted: "", invalid: null }),
  update: {
    UpdatedPaste: ($, { text }) => (isEmpty($.model) ? { ...$.model, pasted: text } : $.model),
    SubmittedPaste: ($) => (isEmpty($.model) ? load($.model.pasted) : $.model),
    SelectedFile: ($, { index }) => onLoaded($.model, (loaded) => ({ ...loaded, selected: index })),
    UpdatedAuthor: ($, { name }) => onLoaded($.model, (loaded) => ({ ...loaded, author: name })),
    UpdatedReply: ($, { guid, text }) => onLoaded($.model, (loaded) => ({ ...loaded, drafts: { ...loaded.drafts, [guid]: text } })),
    ClickedRespond: ($, { guid, action }) => (canRespondTo($.model, guid, action) ? $.run(StampReply.make({ guid, action })) : $.model),
    Stamped: ($, { guid, action, time }) => onLoaded($.model, (loaded) => respond(loaded, guid, action, time)),
    ClickedCopy: ($, { target }) => (isLoaded($.model) ? $.run(CopyText.make({ text: copied($.model.text, target), target })) : $.model),
    Copied: ($, { target }) =>
      onLoaded($.model, (loaded) => ({
        ...loaded,
        copy: { target, result: "copied" },
        unsaved: loaded.unsaved && !CopyTarget.is("Result")(target)
      })),
    FailedCopy: ($, { target }) => onLoaded($.model, (loaded) => ({ ...loaded, copy: { target, result: "failed" } })),
    ClickedOpenAnother: () => ViewerModel.Empty({ pasted: "", invalid: null })
  },
  view: (h, model) => {
    const texts = TEXTS[h.props.language]

    return ViewerModel.match(model, {
      Empty: (empty) => Start(h, texts, empty),
      Loaded: (loaded) => h.main.children(Review(h, texts, loaded))
    })
  }
})
