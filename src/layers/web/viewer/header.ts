import type { Html } from "effect/ui/html"
import type { ReviewRun } from "../../../core/review-run.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import { Reason } from "./parts.ts"
import { AuthorBox, KeepButton, OpenAnotherButton, Title } from "./refs.ts"
import { SkinSwitcher, type Skin } from "./skin.ts"
import type { Texts } from "./texts.ts"
import { copied } from "./viewer-commands.ts"
import { CopyTarget, ViewerMessage, type Loaded, type Message } from "./viewer-model.ts"

type H = Html.H<Message>

export const CopyFailed = (h: H, texts: Texts, model: Loaded) =>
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

export const DiscardActions = (h: H, texts: Texts) =>
  h.div
    .class("actions")
    .children(
      h.button.class("danger").attrs({ type: "button" }).on("click", ViewerMessage.ClickedDiscard()).children(texts.discard),
      h.button.ref(KeepButton).attrs({ type: "button" }).on("click", ViewerMessage.ClickedKeep()).children(texts.keep)
    )

const Discard = (h: H, texts: Texts) =>
  h.div.class("notice confirm").children(h.p.attr("role", "alert").children(texts.discardQuestion), DiscardActions(h, texts))

const copyButton = (h: H, target: typeof CopyTarget.Type, label: string, primary: boolean) =>
  h.button
    .class(primary && "primary")
    .attrs({ type: "button" })
    .on("click", ViewerMessage.ClickedCopy({ target }))
    .children(label)

export const copiedNotice = (texts: Texts, model: Loaded): string =>
  model.copy?.result === "copied" && !CopyTarget.is("Fix")(model.copy.target) ? texts.copied : ""

export const AuthorField = (h: H, texts: Texts, model: Loaded) =>
  h.label.class("author").children(
    texts.author,
    h.input
      .ref(AuthorBox)
      .attrs({ type: "text", autocomplete: "name" })
      .value(model.author)
      .on("input", ({ value }) => ViewerMessage.UpdatedAuthor({ name: value }))
  )

export const Actions = (h: H, texts: Texts, model: Loaded) =>
  h.div
    .class("actions")
    .children(
      copyButton(h, CopyTarget.Result(), texts.copy, model.unsaved),
      copyButton(h, CopyTarget.Table(), texts.copyTable, false),
      h.button.ref(OpenAnotherButton).attrs({ type: "button" }).on("click", ViewerMessage.ClickedOpenAnother()).children(texts.openAnother),
      h.span.class("status").attr("role", "status").children(copiedNotice(texts, model))
    )

export const Notices = (h: H, texts: Texts, model: Loaded) => [
  model.discarding && Discard(h, texts),
  model.failure !== null && h.p.class("notice").attr("role", "alert").children(texts.respondFailed, Reason(h, model.failure)),
  model.unsaved && !model.discarding && h.p.class("notice").attr("role", "status").children(texts.notSaved),
  CopyFailed(h, texts, model)
]

export const chooseSkin = (skin: Skin): Message => ViewerMessage.ChoseSkin({ skin })

export const TopBar = (h: H, texts: Texts, run: ReviewRun, model: Loaded, skin: Skin) =>
  h.header
    .class("top")
    .children(
      h.div
        .class("bar")
        .children(
          h.h1.ref(Title).attrs({ tabindex: "-1" }).children(subjectLabel(run)),
          AuthorField(h, texts, model),
          Actions(h, texts, model),
          SkinSwitcher(h, texts.skin, skin, chooseSkin)
        ),
      Notices(h, texts, model)
    )
