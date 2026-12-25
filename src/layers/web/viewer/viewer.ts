import { Result, Schema } from "effect"
import { Component, Head, type Renderer } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { copied } from "./copy-text.ts"
import { chosenFile, Notice } from "./viewer-files.ts"
import { pageTitle } from "./header.ts"
import { Review, Start } from "./screens.ts"
import { Language, TEXTS } from "./texts.ts"
import { CopyText, DownloadResult, ExpireCopyNotice, LeaveGuard, ReadClipboard, ReadResultFile, StampReply } from "./viewer-commands.ts"
import {
  AuthorBox,
  FoldButton,
  canRespondTo,
  downloadName,
  EMPTY,
  hasUnsaved,
  importReplies,
  isEmpty,
  isLoaded,
  KeepButton,
  load,
  onLoaded,
  OpenAnotherFile,
  openFile,
  openShown,
  PasteBox,
  respond,
  Title,
  toggleFold,
  ViewerMessage,
  ViewerModel,
  withCopied,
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
        DownloadResult.make({ text: $.model.shown.text, name })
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
    ToggledFold: ($, { fold }) => $.set(onLoaded($.model, (loaded) => toggleFold(loaded, fold))).run(focus(FoldButton.at(fold))),
    UpdatedAuthor: ($, { name }) => onLoaded($.model, (loaded) => ({ ...loaded, author: name })),
    ClickedEnterAuthor: ($) => $.run(focus(AuthorBox)),
    ChangedHistory: ($, { id, view }) => onLoaded($.model, (loaded) => ({ ...loaded, histories: { ...loaded.histories, [id]: view } })),
    UpdatedReply: ($, { guid, text }) => onLoaded($.model, (loaded) => ({ ...loaded, drafts: { ...loaded.drafts, [guid]: text } })),
    ClickedRespond: ($, { guid, action }) =>
      isLoaded($.model) && canRespondTo($.model, guid, action) ? $.run(StampReply.make({ guid, action })) : $.model,
    Stamped: ($, { guid, action, id, time }) => onLoaded($.model, (loaded) => respond(loaded, guid, action, { id, time })),
    ClickedCopy: ($, { target }) =>
      isLoaded($.model) ? $.run(CopyText.make({ text: copied($.model.shown, target), target, revision: $.model.revision })) : $.model,
    Copied: ($, { target, revision }) =>
      isLoaded($.model) ? $.set(withCopied($.model, target, revision)).run(ExpireCopyNotice.make()) : $.model,
    FailedCopy: ($, { target }) => onLoaded($.model, (loaded) => ({ ...loaded, copy: { target, result: "failed" } })),
    ExpiredCopyNotice: ($) => onLoaded($.model, (loaded) => (loaded.copy?.result === "copied" ? { ...loaded, copy: null } : loaded)),
    ClickedDiscard: ($) => {
      if (!isLoaded($.model) || $.model.discarding === null) return $.model

      const { name, shown } = $.model.discarding

      return $.set(openShown($.model, shown, name)).run(focus(Title))
    },
    ClickedKeep: ($) => (isLoaded($.model) ? $.set({ ...$.model, discarding: null }).run(focus(OpenAnotherFile)) : $.model)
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
