import { DateTime, Effect, Result, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { addReply, findingViews } from "../../../core/replies.ts"
import { filesWithFindings } from "../../../core/run-view.ts"
import { canRespond, replyOf, ResponseAction, type Draft } from "./discussion.ts"
import { parseOnce } from "./parse-once.ts"

export const CopyTarget = UiSchema.TaggedEnum({ Result: {}, Table: {}, Fix: { guid: Schema.String } })

export type CopyTarget = typeof CopyTarget.Type

export const ViewerMessage = UiSchema.TaggedEnum({
  UpdatedPaste: { text: Schema.String },
  SubmittedPaste: {},
  SelectedFile: { index: Schema.Int },
  UpdatedAuthor: { name: Schema.String },
  UpdatedReply: { guid: Schema.String, text: Schema.String },
  ClickedRespond: { guid: Schema.String, action: ResponseAction },
  Stamped: { guid: Schema.String, action: ResponseAction, time: Schema.String },
  ClickedCopy: { target: CopyTarget },
  Copied: { target: CopyTarget },
  FailedCopy: { target: CopyTarget },
  ClickedOpenAnother: {}
})

export const ViewerModel = UiSchema.TaggedEnum({
  Empty: { pasted: Schema.String, invalid: Schema.NullOr(Schema.String) },
  Loaded: {
    text: Schema.String,
    selected: Schema.NullOr(Schema.Int),
    author: Schema.String,
    drafts: Schema.Record(Schema.String, Schema.String),
    unsaved: Schema.Boolean,
    failure: Schema.NullOr(Schema.String),
    copy: Schema.NullOr(Schema.Struct({ target: CopyTarget, result: Schema.Literals(["copied", "failed"]) }))
  }
})

export type Model = typeof ViewerModel.Type

export type Loaded = Extract<Model, { readonly _tag: "Loaded" }>

export const isEmpty = ViewerModel.is("Empty")

export const isLoaded = ViewerModel.is("Loaded")

export const CopyText = Command.make("swarm-review/CopyText", { args: { text: Schema.String, target: CopyTarget } }, ({ text, target }) =>
  Effect.tryPromise({ try: () => navigator.clipboard.writeText(text), catch: () => "not copied" }).pipe(
    Effect.match({ onSuccess: () => ViewerMessage.Copied({ target }), onFailure: () => ViewerMessage.FailedCopy({ target }) })
  )
)

export const StampReply = Command.make(
  "swarm-review/StampReply",
  { args: { guid: Schema.String, action: ResponseAction } },
  ({ guid, action }) => Effect.map(DateTime.now, (now) => ViewerMessage.Stamped({ guid, action, time: DateTime.formatIso(now) }))
)

export const load = (text: string): Model => {
  const parsed = parseOnce(text)

  if (!parsed.ok) return ViewerModel.Empty({ pasted: text, invalid: parsed.reason })

  return ViewerModel.Loaded({
    text,
    selected: filesWithFindings(parsed.run).length > 0 ? 0 : null,
    author: "",
    drafts: {},
    unsaved: false,
    failure: null,
    copy: null
  })
}

const draftOf = (loaded: Loaded, guid: string): Draft => ({ author: loaded.author, text: loaded.drafts[guid] ?? "" })

const tableOf = (text: string): string => {
  const parsed = parseOnce(text)

  return parsed.ok ? toTsv(findingTable(findingViews(parsed.run))) : ""
}

export const canRespondTo = (model: Model, guid: string, action: ResponseAction): boolean =>
  isLoaded(model) && canRespond(draftOf(model, guid), action)

const fixLinesOf = (text: string, guid: string): string => {
  const parsed = parseOnce(text)
  const fix = parsed.ok ? parsed.run.findings.find((finding) => finding.guid === guid)?.fix : undefined

  return fix === undefined ? "" : fix.lines.join("\n")
}

export const copied = (text: string, target: CopyTarget): string =>
  CopyTarget.match(target, { Result: () => text, Table: () => tableOf(text), Fix: ({ guid }) => fixLinesOf(text, guid) })

export const isFixCopy = (target: CopyTarget, guid: string): boolean => CopyTarget.is("Fix")(target) && target.guid === guid

export const respond = (loaded: Loaded, guid: string, action: ResponseAction, time: string): Loaded => {
  const draft = draftOf(loaded, guid)

  if (!canRespond(draft, action)) return loaded

  const written = addReply(loaded.text, guid, replyOf(draft, action, time))

  if (Result.isFailure(written)) return { ...loaded, failure: written.failure }

  const drafts = Object.fromEntries(Object.entries(loaded.drafts).filter(([key]) => key !== guid))

  return { ...loaded, text: written.success.text, drafts, unsaved: true, failure: null, copy: null }
}

export const onLoaded = (model: Model, change: (loaded: Loaded) => Model): Model => (isLoaded(model) ? change(model) : model)
