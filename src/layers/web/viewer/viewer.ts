import { Result, Schema } from "effect"
import { Component, Head, type Renderer } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Review, Start } from "./screens.ts"
import { Language, TEXTS } from "./texts.ts"
import { copied } from "./copy-text.ts"
import { chosenFile, Discarding, Notice } from "./file-io.ts"
import {
  AuthorBox,
  canRespondTo,
  CopyTarget,
  CopyText,
  downloadName,
  DownloadResult,
  EMPTY,
  ExpireCopyNotice,
  hasUnsaved,
  importReplies,
  isEmpty,
  isLoaded,
  KeepButton,
  LeaveGuard,
  load,
  onLoaded,
  OpenAnotherButton,
  openFile,
  pageTitle,
  PasteBox,
  ReadClipboard,
  ReadResultFile,
  respond,
  StampReply,
  Title,
  ViewerMessage,
  ViewerModel,
  withFileProblem,
  type Model
} from "./viewer-model.ts"

const focus = <N extends HTMLElement>(ref: Renderer.Ref<N>) => HtmlCommand.focus(ref, () => Component.noop)

const focusShown = (model: Model) => (isLoaded(model) ? focus(Title) : focus(PasteBox))

export const Viewer = Html.component({
  name: "ReviewdeskViewer",
  props: Schema.Struct({ language: Language }),
  model: ViewerModel,
  message: ViewerMessage
}).make({
  init: () => EMPTY,
  update: {
    ChoseFiles: ($, { files, purpose }) =>
      Result.match(chosenFile(files), {
        onFailure: (problem) => withFileProblem($.model, problem),
        onSuccess: (file) => (file === undefined ? $.model : $.run(ReadResultFile.make({ file, purpose })))
      }),
    ReadFile: ($, { name, text, purpose }) => {
      if (purpose === "import") return onLoaded($.model, (loaded) => importReplies(loaded, name, text))

      const opened = openFile($.model, name, text)

      if (isLoaded(opened) && opened.discarding !== null) return $.set(opened).run(focus(KeepButton))

      return opened.fileProblem === null ? $.set(opened).run(focus(Title)) : opened
    },
    FailedReadFile: ($, { problem }) => withFileProblem($.model, problem),
    ClickedDownload: ($) => {
      if (!isLoaded($.model)) return $.model

      const name = downloadName($.model)

      return $.set({ ...$.model, unsaved: false, fileProblem: null, notice: Notice.Downloaded({ name }), copy: null }).run(
        DownloadResult.make({ text: $.model.text, name })
      )
    },
    UpdatedPaste: ($, { text }) => (isEmpty($.model) ? { ...$.model, pasted: text, clipboardFailed: false } : $.model),
    SubmittedPaste: ($) => {
      if (!isEmpty($.model)) return $.model

      const shown = load($.model.pasted)

      return $.set(shown).run(focusShown(shown))
    },
    ClickedReadClipboard: ($) => (isEmpty($.model) ? $.run(ReadClipboard.make()) : $.model),
    ReadClipboard: ($, { text }) => {
      if (!isEmpty($.model)) return $.model

      const shown = load(text)

      return $.set(shown).run(focusShown(shown))
    },
    FailedReadClipboard: ($) => (isEmpty($.model) ? { ...$.model, clipboardFailed: true } : $.model),
    SelectedFile: ($, { index }) => onLoaded($.model, (loaded) => ({ ...loaded, selected: index })),
    UpdatedAuthor: ($, { name }) => onLoaded($.model, (loaded) => ({ ...loaded, author: name })),
    ClickedEnterAuthor: ($) => $.run(focus(AuthorBox)),
    UpdatedReply: ($, { guid, text }) => onLoaded($.model, (loaded) => ({ ...loaded, drafts: { ...loaded.drafts, [guid]: text } })),
    ClickedRespond: ($, { guid, action }) => (canRespondTo($.model, guid, action) ? $.run(StampReply.make({ guid, action })) : $.model),
    Stamped: ($, { guid, action, id, time }) => onLoaded($.model, (loaded) => respond(loaded, guid, action, { id, time })),
    ClickedCopy: ($, { target }) => (isLoaded($.model) ? $.run(CopyText.make({ text: copied($.model.text, target), target })) : $.model),
    Copied: ($, { target }) =>
      isLoaded($.model)
        ? $.set({
            ...$.model,
            copy: { target, result: "copied" },
            notice: null,
            unsaved: $.model.unsaved && !CopyTarget.is("Result")(target)
          }).run(ExpireCopyNotice.make())
        : $.model,
    FailedCopy: ($, { target }) => onLoaded($.model, (loaded) => ({ ...loaded, copy: { target, result: "failed" } })),
    ExpiredCopyNotice: ($) => onLoaded($.model, (loaded) => (loaded.copy?.result === "copied" ? { ...loaded, copy: null } : loaded)),
    ClickedOpenAnother: ($) =>
      isLoaded($.model) && hasUnsaved($.model)
        ? $.set({ ...$.model, discarding: Discarding.ToStart() }).run(focus(KeepButton))
        : $.set(EMPTY).run(focus(PasteBox)),
    ClickedDiscard: ($) => {
      const discarding = isLoaded($.model) ? $.model.discarding : null

      return discarding !== null && Discarding.is("ToFile")(discarding)
        ? $.set(openFile(EMPTY, discarding.name, discarding.text)).run(focus(Title))
        : $.set(EMPTY).run(focus(PasteBox))
    },
    ClickedKeep: ($) => (isLoaded($.model) ? $.set({ ...$.model, discarding: null }).run(focus(OpenAnotherButton)) : $.model)
  },
  subscriptions: ({ model }) => [isLoaded(model) && hasUnsaved(model) && LeaveGuard],
  head: ({ model, props }) => [Head.title(pageTitle(TEXTS[props.language], model))],
  view: (h, model) => {
    const texts = TEXTS[h.props.language]

    return ViewerModel.match(model, {
      Empty: (empty) => Start(h, texts, empty),
      Loaded: (loaded) => Review(h, texts, loaded)
    })
  }
})
