import { Predicate, Result, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { parseSarif } from "../../../core/parse-run.ts"
import { addReply, mergeReplies, replyFailureMessage } from "../../../core/replies.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { defaultFileName, FileProblem, FilePurpose, Notice, resultFileName } from "./viewer-files.ts"
import { firstFile } from "./file-list.ts"
import { canRespondIn, ResponseAction, responseOf, type Draft } from "./response-draft.ts"

export const CopyTarget = UiSchema.TaggedEnum({ Result: {}, Table: {}, Fix: { guid: Schema.String } })

const HistoryView = Schema.Struct({ open: Schema.Boolean, time: Schema.optional(Schema.String) })

const Files = Schema.Array(Schema.instanceOf(File))

export const ViewerMessage = UiSchema.TaggedEnum({
  ChoseFiles: { files: Files, purpose: FilePurpose },
  ReadFile: { name: Schema.String, text: Schema.String, purpose: FilePurpose },
  FailedReadFile: { problem: FileProblem, purpose: FilePurpose },
  ClickedDownload: {},
  UpdatedPaste: { text: Schema.String },
  SubmittedPaste: {},
  ClickedReadClipboard: {},
  ReadClipboard: { text: Schema.String },
  FailedReadClipboard: {},
  SelectedFile: { index: Schema.Int },
  ToggledFold: { fold: Schema.String },
  UpdatedAuthor: { name: Schema.String },
  ClickedEnterAuthor: {},
  ChangedHistory: { id: Schema.String, view: HistoryView },
  UpdatedReply: { guid: Schema.String, text: Schema.String },
  ClickedRespond: { guid: Schema.String, action: ResponseAction },
  Stamped: { guid: Schema.String, action: ResponseAction, id: Schema.String, time: Schema.String },
  ClickedCopy: { target: CopyTarget },
  Copied: { target: CopyTarget, revision: Schema.Int },
  FailedCopy: { target: CopyTarget },
  ExpiredCopyNotice: {},
  ClickedDiscard: {},
  ClickedKeep: {}
})

export interface Shown {
  readonly text: string
  readonly run: ReviewRun
}

const Shown = Schema.declare(
  (value): value is Shown => Predicate.isObject(value) && Predicate.isString(value["text"]) && Predicate.isObject(value["run"])
)

export const ViewerModel = UiSchema.TaggedEnum({
  Empty: {
    pasted: Schema.String,
    invalid: Schema.NullOr(Schema.String),
    clipboardFailed: Schema.Boolean,
    fileProblem: Schema.NullOr(FileProblem)
  },
  Loaded: {
    shown: Shown,
    revision: Schema.Int,
    fileName: Schema.NullOr(Schema.String),
    selected: Schema.NullOr(Schema.Int),
    unfolded: Schema.Array(Schema.String),
    author: Schema.String,
    drafts: Schema.Record(Schema.String, Schema.String),
    histories: Schema.Record(Schema.String, HistoryView),
    unsaved: Schema.Boolean,
    discarding: Schema.NullOr(Schema.Struct({ name: Schema.String, shown: Shown })),
    failure: Schema.NullOr(Schema.String),
    fileProblem: Schema.NullOr(FileProblem),
    notice: Schema.NullOr(Notice),
    copy: Schema.NullOr(Schema.Struct({ target: CopyTarget, result: Schema.Literals(["copied", "failed"]) }))
  }
})

export type Model = typeof ViewerModel.Type

export type Loaded = Extract<Model, { readonly _tag: "Loaded" }>

export const isEmpty = ViewerModel.is("Empty")

export const isLoaded = ViewerModel.is("Loaded")

export const EMPTY: Model = ViewerModel.Empty({ pasted: "", invalid: null, clipboardFailed: false, fileProblem: null })

export const Title = Html.ref("reviewdesk/Title", "h1")

export const PasteBox = Html.ref("reviewdesk/PasteBox", "textarea")

export const AuthorBox = Html.ref("reviewdesk/AuthorBox", "input")

export const OpenAnotherFile = Html.ref("reviewdesk/OpenAnotherFile", "input")

export const KeepButton = Html.ref("reviewdesk/KeepButton", "button")

export const FoldButton = Html.ref("reviewdesk/FoldButton", "button")

export const openShown = (model: Model, shown: Shown, fileName: string | null): Loaded =>
  ViewerModel.Loaded({
    shown,
    revision: isLoaded(model) ? model.revision + 1 : 0,
    fileName,
    selected: firstFile(shown.run),
    unfolded: [],
    author: "",
    drafts: {},
    histories: {},
    unsaved: false,
    discarding: null,
    failure: null,
    fileProblem: null,
    notice: null,
    copy: null
  })

export const load = (text: string): Model => {
  const parsed = parseSarif(text)

  return parsed.ok
    ? openShown(EMPTY, { text, run: parsed.run }, null)
    : ViewerModel.Empty({ pasted: text, invalid: parsed.reason, clipboardFailed: false, fileProblem: null })
}

export const withFileProblem = (model: Model, problem: FileProblem | null): Model =>
  isLoaded(model) ? { ...model, discarding: null, fileProblem: problem, notice: null } : { ...model, fileProblem: problem }

export const openFile = (model: Model, name: string, text: string): Model => {
  const parsed = parseSarif(text)

  if (!parsed.ok) return withFileProblem(model, FileProblem.Invalid({ name, reason: parsed.reason }))

  const shown = { text, run: parsed.run }

  if (isLoaded(model) && hasUnsaved(model)) return { ...model, discarding: { name, shown }, fileProblem: null, notice: null }

  return openShown(model, shown, name)
}

export const importReplies = (loaded: Loaded, name: string, incoming: string): Loaded => {
  const merged = mergeReplies(loaded.shown.text, incoming)

  if (Result.isFailure(merged))
    return { ...loaded, discarding: null, fileProblem: FileProblem.NotImported({ name, reason: merged.failure }), notice: null }

  const { text, run, imported } = merged.success

  return {
    ...loaded,
    shown: { text, run },
    revision: imported > 0 ? loaded.revision + 1 : loaded.revision,
    unsaved: loaded.unsaved || imported > 0,
    fileProblem: null,
    notice: Notice.Imported({ name, count: imported }),
    copy: null
  }
}

export const downloadName = ({ fileName, shown }: Loaded): string => {
  const fallback = defaultFileName(shown.run)

  return fileName === null ? fallback : resultFileName(fileName, fallback)
}

export const hasUnsaved = (loaded: Loaded): boolean => loaded.unsaved || Object.values(loaded.drafts).some((draft) => draft.trim() !== "")

const draftOf = (loaded: Loaded, guid: string): Draft => ({ author: loaded.author, text: loaded.drafts[guid] ?? "" })

export const canRespondTo = (loaded: Loaded, guid: string, action: ResponseAction): boolean =>
  loaded.shown.run.findings.some((finding) => finding.guid === guid && canRespondIn(finding, draftOf(loaded, guid), action))

export const withCopied = (loaded: Loaded, target: typeof CopyTarget.Type, revision: number): Loaded => ({
  ...loaded,
  copy: { target, result: "copied" },
  notice: null,
  unsaved: loaded.unsaved && !(CopyTarget.is("Result")(target) && revision === loaded.revision)
})

export const isFixCopy = (target: typeof CopyTarget.Type, guid: string): boolean => CopyTarget.is("Fix")(target) && target.guid === guid

interface Stamp {
  readonly id: string
  readonly time: string
}

export const respond = (loaded: Loaded, guid: string, action: ResponseAction, stamp: Stamp): Loaded => {
  if (!canRespondTo(loaded, guid, action)) return loaded

  const written = addReply(loaded.shown.text, guid, { ...responseOf(draftOf(loaded, guid), action), ...stamp })

  if (Result.isFailure(written)) return { ...loaded, failure: replyFailureMessage(written.failure) }

  const { text, run } = written.success
  const drafts = Object.fromEntries(Object.entries(loaded.drafts).filter(([key]) => key !== guid))

  return {
    ...loaded,
    shown: { text, run },
    revision: loaded.revision + 1,
    drafts,
    unsaved: true,
    failure: null,
    notice: null,
    copy: null
  }
}

export const toggleFold = (loaded: Loaded, fold: string): Loaded => ({
  ...loaded,
  unfolded: loaded.unfolded.includes(fold) ? loaded.unfolded.filter((other) => other !== fold) : [...loaded.unfolded, fold]
})

export const onLoaded = (model: Model, change: (loaded: Loaded) => Model): Model => (isLoaded(model) ? change(model) : model)
