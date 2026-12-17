import { Context, DateTime, Effect, Result, Schema } from "effect"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlSubscription } from "effect/ui/html"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { addReply, findingViews, replyFailureMessage } from "../../../core/replies.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import { canRespondIn, responseOf, ResponseAction, type Draft } from "./discussion.ts"
import { firstFile } from "./file-list.ts"
import { parseOnce } from "./parse-once.ts"
import type { Texts } from "./texts.ts"

export const CopyTarget = UiSchema.TaggedEnum({ Result: {}, Table: {}, Fix: { guid: Schema.String } })

type CopyTarget = typeof CopyTarget.Type

export const ViewerMessage = UiSchema.TaggedEnum({
  UpdatedPaste: { text: Schema.String },
  SubmittedPaste: {},
  ClickedReadClipboard: {},
  ReadClipboard: { text: Schema.String },
  FailedReadClipboard: {},
  SelectedFile: { index: Schema.Int },
  UpdatedAuthor: { name: Schema.String },
  ClickedEnterAuthor: {},
  UpdatedReply: { guid: Schema.String, text: Schema.String },
  ClickedRespond: { guid: Schema.String, action: ResponseAction },
  Stamped: { guid: Schema.String, action: ResponseAction, time: Schema.String },
  ClickedCopy: { target: CopyTarget },
  Copied: { target: CopyTarget },
  FailedCopy: { target: CopyTarget },
  ExpiredCopyNotice: {},
  ClickedOpenAnother: {},
  ClickedDiscard: {},
  ClickedKeep: {}
})

export const ViewerModel = UiSchema.TaggedEnum({
  Empty: { pasted: Schema.String, invalid: Schema.NullOr(Schema.String), clipboardFailed: Schema.Boolean },
  Loaded: {
    text: Schema.String,
    selected: Schema.NullOr(Schema.Int),
    author: Schema.String,
    drafts: Schema.Record(Schema.String, Schema.String),
    unsaved: Schema.Boolean,
    discarding: Schema.Boolean,
    failure: Schema.NullOr(Schema.String),
    copy: Schema.NullOr(Schema.Struct({ target: CopyTarget, result: Schema.Literals(["copied", "failed"]) }))
  }
})

export type Model = typeof ViewerModel.Type

export type Loaded = Extract<Model, { readonly _tag: "Loaded" }>

export const isEmpty = ViewerModel.is("Empty")

export const isLoaded = ViewerModel.is("Loaded")

export const EMPTY: Model = ViewerModel.Empty({ pasted: "", invalid: null, clipboardFailed: false })

export const Title = Html.ref("swarm-review/Title", "h1")

export const PasteBox = Html.ref("swarm-review/PasteBox", "textarea")

export const AuthorBox = Html.ref("swarm-review/AuthorBox", "input")

export const OpenAnotherButton = Html.ref("swarm-review/OpenAnotherButton", "button")

export const KeepButton = Html.ref("swarm-review/KeepButton", "button")

export const CopyText = Command.make("swarm-review/CopyText", { args: { text: Schema.String, target: CopyTarget } }, ({ text, target }) =>
  Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: () => "not copied" }).pipe(
    Effect.match({ onSuccess: () => ViewerMessage.Copied({ target }), onFailure: () => ViewerMessage.FailedCopy({ target }) })
  )
)

export const ReadClipboard = Command.make("swarm-review/ReadClipboard", {}, () =>
  Effect.tryPromise({ try: () => navigator.clipboard.readText(), catch: () => "not read" }).pipe(
    Effect.match({ onSuccess: (text) => ViewerMessage.ReadClipboard({ text }), onFailure: () => ViewerMessage.FailedReadClipboard() })
  )
)

const COPY_NOTICE_SHOWN = "4 seconds"

export const ExpireCopyNotice = Command.make("swarm-review/ExpireCopyNotice", { mode: "switch" }, () =>
  Effect.as(Effect.sleep(COPY_NOTICE_SHOWN), ViewerMessage.ExpiredCopyNotice())
)

export const StampReply = Command.make(
  "swarm-review/StampReply",
  { args: { guid: Schema.String, action: ResponseAction } },
  ({ guid, action }) => Effect.map(DateTime.now, (now) => ViewerMessage.Stamped({ guid, action, time: DateTime.formatIso(now) }))
)

export const LEAVE_GUARD = "swarm-review/LeaveGuard"

export const LeaveGuard: Subscription.Subscription<never> = Subscription.direct(LEAVE_GUARD, undefined, null, (context) =>
  Context.get(context, HtmlSubscription.GlobalEvents).listen("window", "beforeunload", { capture: false }, (_event, preventDefault) => {
    preventDefault()
  })
)

export const load = (text: string): Model => {
  const parsed = parseOnce(text)

  if (!parsed.ok) return ViewerModel.Empty({ pasted: text, invalid: parsed.reason, clipboardFailed: false })

  return ViewerModel.Loaded({
    text,
    selected: firstFile(parsed.run),
    author: "",
    drafts: {},
    unsaved: false,
    discarding: false,
    failure: null,
    copy: null
  })
}

export const pageTitle = (texts: Texts, model: Model): string => {
  const parsed = isLoaded(model) ? parseOnce(model.text) : undefined

  return parsed?.ok === true ? texts.pageTitle(subjectLabel(parsed.run)) : texts.title
}

export const hasUnsaved = (loaded: Loaded): boolean => loaded.unsaved || Object.values(loaded.drafts).some((draft) => draft.trim() !== "")

const draftOf = (loaded: Loaded, guid: string): Draft => ({ author: loaded.author, text: loaded.drafts[guid] ?? "" })

const tableOf = (text: string): string => {
  const parsed = parseOnce(text)

  return parsed.ok ? toTsv(findingTable(findingViews(parsed.run))) : ""
}

export const canRespondTo = (model: Model, guid: string, action: ResponseAction): boolean => {
  const parsed = isLoaded(model) ? parseOnce(model.text) : undefined
  const finding = parsed?.ok === true ? parsed.run.findings.find((candidate) => candidate.guid === guid) : undefined

  return isLoaded(model) && finding !== undefined && canRespondIn(finding, draftOf(model, guid), action)
}

const fixLinesOf = (text: string, guid: string): string => {
  const parsed = parseOnce(text)
  const fix = parsed.ok ? parsed.run.findings.find((finding) => finding.guid === guid)?.fix : undefined

  return fix === undefined ? "" : fix.lines.join("\n")
}

export const copied = (text: string, target: CopyTarget): string =>
  CopyTarget.match(target, { Result: () => text, Table: () => tableOf(text), Fix: ({ guid }) => fixLinesOf(text, guid) })

export const isFixCopy = (target: CopyTarget, guid: string): boolean => CopyTarget.is("Fix")(target) && target.guid === guid

export const respond = (loaded: Loaded, guid: string, action: ResponseAction, time: string): Loaded => {
  if (!canRespondTo(loaded, guid, action)) return loaded

  const written = addReply(loaded.text, guid, { ...responseOf(draftOf(loaded, guid), action), time })

  if (Result.isFailure(written)) return { ...loaded, failure: replyFailureMessage(written.failure) }

  const drafts = Object.fromEntries(Object.entries(loaded.drafts).filter(([key]) => key !== guid))

  return { ...loaded, text: written.success.text, drafts, unsaved: true, failure: null, copy: null }
}

export const onLoaded = (model: Model, change: (loaded: Loaded) => Model): Model => (isLoaded(model) ? change(model) : model)
