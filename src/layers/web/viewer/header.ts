import type { Html } from "effect/ui/html"
import { subjectLabel } from "../../../core/run-view.ts"
import { FileButton, FileProblemAlert } from "./file-parts.ts"
import { Reason } from "./parts.ts"
import type { Texts } from "./texts.ts"
import { copied } from "./copy-text.ts"
import { Notice } from "./viewer-files.ts"
import {
  AuthorBox,
  CopyTarget,
  isLoaded,
  KeepButton,
  OpenAnotherFile,
  Title,
  ViewerMessage,
  type Loaded,
  type Model
} from "./viewer-model.ts"

export const pageTitle = (texts: Texts, model: Model): string =>
  isLoaded(model) ? texts.pageTitle(subjectLabel(model.shown.run)) : texts.title

type H = Html.H<typeof ViewerMessage.Type>

const CopyFailed = (h: H, texts: Texts, model: Loaded) =>
  model.copy?.result === "failed" &&
  h.div
    .class("notice")
    .children(
      h.p.attr("role", "alert").children(texts.copyFailed),
      h.label(
        CopyTarget.match(model.copy.target, { Result: () => texts.resultText, Table: () => texts.tableText, Fix: () => texts.fixText }),
        h.textarea.attrs({ rows: "6", readonly: "" }).value(copied(model.shown, model.copy.target))
      )
    )

const Discard = (h: H, texts: Texts, name: string) =>
  h.div
    .class("notice confirm")
    .children(
      h.p.attr("role", "alert").children(texts.discardQuestion(name)),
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

const statusText = (texts: Texts, model: Loaded): string => {
  if (model.copy?.result === "copied" && !CopyTarget.is("Fix")(model.copy.target)) return texts.copied

  return model.notice === null
    ? ""
    : Notice.match(model.notice, {
        Downloaded: ({ name }) => texts.downloaded(name),
        Imported: ({ name, added }) => texts.imported(name, added)
      })
}

export const TopBar = (h: H, texts: Texts, model: Loaded) =>
  h.header.class("top").children(
    h.div.class("bar").children(
      h.h1.ref(Title).attrs({ tabindex: "-1" }).children(subjectLabel(model.shown.run)),
      h.label.class("author").children(
        texts.author,
        h.input
          .ref(AuthorBox)
          .attrs({ type: "text", autocomplete: "name" })
          .value(model.author)
          .on("input", ({ value }) => ViewerMessage.UpdatedAuthor({ name: value }))
      ),
      h.div.class("actions").children(
        h.button
          .class(model.unsaved && "primary")
          .attrs({ type: "button" })
          .on("click", ViewerMessage.ClickedDownload())
          .children(texts.download),
        copyButton(h, CopyTarget.Result(), texts.copy, false),
        copyButton(h, CopyTarget.Table(), texts.copyTable, false),
        FileButton(h, texts.importReplies, "import", false),
        FileButton(h, texts.openAnother, "open", false, OpenAnotherFile),
        h.span.class("status").attr("role", "status").children(statusText(texts, model))
      )
    ),
    model.discarding !== null && Discard(h, texts, model.discarding.name),
    model.fileProblem !== null && FileProblemAlert(h, texts, model.fileProblem),
    model.failure !== null && h.p.class("notice").attr("role", "alert").children(texts.respondFailed, Reason(h, model.failure)),
    h.div.attr("role", "status").children(model.unsaved && model.discarding === null && h.p.class("notice").children(texts.notSaved)),
    CopyFailed(h, texts, model)
  )
