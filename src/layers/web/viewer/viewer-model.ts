import { Result, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { addReply } from "../../../core/replies.ts"
import { canRespond, replyOf, ResponseAction, type Draft } from "./discussion.ts"
import { firstFile } from "./file-list.ts"
import { ExpandDirectionSchema, GithubState, GithubTab, githubStart } from "./github/state.ts"
import { parseOnce } from "./parse-once.ts"
import { Skin } from "./skin.ts"
import { DragMode, Frame, Measure, MenuKind, PanelTab, QuickMode, VscodeState, vscodeStart } from "./vscode/state.ts"

export const CopyTarget = UiSchema.TaggedEnum({ Result: {}, Table: {}, Fix: { guid: Schema.String } })

type CopyTarget = typeof CopyTarget.Type

const GITHUB_MESSAGES = {
  SwitchedGithubTab: { tab: GithubTab },
  PressedGithubTabKey: { key: Schema.String },
  ToggledGithubTree: {},
  FilteredGithubFiles: { text: Schema.String },
  ToggledGithubFile: { index: Schema.Int },
  ToggledGithubViewed: { index: Schema.Int },
  ExpandedGithubGap: { key: Schema.String, direction: ExpandDirectionSchema, hidden: Schema.Int },
  ToggledGithubResolved: { guid: Schema.String },
  OpenedGithubReply: { guid: Schema.String },
  CancelledGithubReply: { guid: Schema.String }
}

const VSCODE_MESSAGES = {
  ToggledVscodeSidebar: {},
  ToggledVscodePanel: {},
  SwitchedVscodePanel: { tab: PanelTab },
  OpenedVscodeTab: { tab: Schema.String, pinned: Schema.Boolean },
  SelectedVscodeTab: { group: Schema.Int, tab: Schema.String },
  PinnedVscodeTab: { group: Schema.Int, tab: Schema.String },
  ClosedVscodeTab: { group: Schema.Int, tab: Schema.String },
  ClosedVscodeAll: {},
  SplitVscodeEditor: {},
  FocusedVscodeGroup: { group: Schema.Int },
  OpenedVscodeCriterion: { id: Schema.String },
  NavigatedVscode: { direction: Schema.Literals(["back", "forward"]) },
  ToggledVscodeThread: { guid: Schema.String },
  OpenedVscodeReply: { guid: Schema.String },
  ClosedVscodeReply: { guid: Schema.String },
  GrabbedVscodeWidget: { guid: Schema.String, mode: DragMode, x: Schema.Finite, y: Schema.Finite, from: Frame },
  DraggedVscodeWidget: { x: Schema.Finite, y: Schema.Finite },
  DroppedVscodeWidget: {},
  NudgedVscodeWidget: { guid: Schema.String, x: Schema.Finite, y: Schema.Finite, from: Frame },
  ResetVscodeWidget: { guid: Schema.String, docked: Schema.Boolean },
  FocusedVscodeWidget: { guid: Schema.String },
  MeasuredVscodeEditor: { group: Schema.Int, measure: Measure },
  ClickedVscodeLine: { tab: Schema.String, line: Schema.Int },
  PressedVscodeEditorKey: { tab: Schema.String, key: Schema.String },
  ToggledVscodeDiff: {},
  FilteredVscodeComments: { text: Schema.String },
  ToggledVscodeCommentFile: { file: Schema.Int },
  CollapsedVscodeComments: {},
  CollapsedVscodeTree: {},
  RevealedVscodeThread: { guid: Schema.String, file: Schema.Int },
  OpenedVscodeMenu: { kind: MenuKind, x: Schema.Finite, y: Schema.Finite },
  ClosedVscodeMenu: {},
  PressedVscodeMenuKey: { key: Schema.String, at: Schema.Int, count: Schema.Int },
  OpenedVscodeSettings: {},
  ClosedVscodeSettings: {},
  OpenedVscodeQuick: { mode: QuickMode },
  UpdatedVscodeQuick: { text: Schema.String },
  PressedVscodeQuickKey: { key: Schema.String },
  ChoseVscodeQuick: { at: Schema.Int },
  ClosedVscodeQuick: {},
  DismissedVscodeUnsaved: {},
  Ticked: { time: Schema.String }
}

export const ViewerMessage = UiSchema.TaggedEnum({
  UpdatedPaste: { text: Schema.String },
  SubmittedPaste: {},
  ClickedReadClipboard: {},
  ReadClipboard: { text: Schema.String },
  FailedReadClipboard: {},
  ChoseSkin: { skin: Skin },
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
  ClosedNotice: {},
  ClickedOpenAnother: {},
  ClickedDiscard: {},
  ClickedKeep: {},
  PressedTreeKey: { current: Schema.String, key: Schema.String },
  ClickedTreeFolder: { key: Schema.String },
  ActivatedTreeFile: { index: Schema.Int, pinned: Schema.Boolean },
  ...GITHUB_MESSAGES,
  ...VSCODE_MESSAGES
})

export type Message = typeof ViewerMessage.Type

const Page = UiSchema.TaggedEnum({
  Empty: { pasted: Schema.String, invalid: Schema.NullOr(Schema.String), clipboardFailed: Schema.Boolean },
  Loaded: {
    text: Schema.String,
    selected: Schema.NullOr(Schema.Int),
    author: Schema.String,
    drafts: Schema.Record(Schema.String, Schema.String),
    unsaved: Schema.Boolean,
    discarding: Schema.Boolean,
    failure: Schema.NullOr(Schema.String),
    copy: Schema.NullOr(Schema.Struct({ target: CopyTarget, result: Schema.Literals(["copied", "failed"]) })),
    github: GithubState,
    vscode: VscodeState
  }
})

export type Model = typeof Page.Type

export type Loaded = Extract<Model, { readonly _tag: "Loaded" }>

export const ViewerModel = Schema.Struct({ skin: Skin, page: Page })

export const isEmpty = Page.is("Empty")

export const isLoaded = Page.is("Loaded")

export const EMPTY: Model = Page.Empty({ pasted: "", invalid: null, clipboardFailed: false })

export const load = (text: string): Model => {
  const parsed = parseOnce(text)

  if (!parsed.ok) return Page.Empty({ pasted: text, invalid: parsed.reason, clipboardFailed: false })

  const first = firstFile(parsed.run)

  return Page.Loaded({
    text,
    selected: first,
    author: "",
    drafts: {},
    unsaved: false,
    discarding: false,
    failure: null,
    copy: null,
    github: githubStart(first),
    vscode: vscodeStart(first)
  })
}

export const hasUnsaved = (loaded: Loaded): boolean => loaded.unsaved || Object.values(loaded.drafts).some((draft) => draft.trim() !== "")

const draftOf = (loaded: Loaded, guid: string): Draft => ({ author: loaded.author, text: loaded.drafts[guid] ?? "" })

export const canRespondTo = (model: Model, guid: string, action: ResponseAction): boolean =>
  isLoaded(model) && canRespond(draftOf(model, guid), action)

export const isFixCopy = (target: CopyTarget, guid: string): boolean => CopyTarget.is("Fix")(target) && target.guid === guid

export const respond = (loaded: Loaded, guid: string, action: ResponseAction, time: string): Loaded => {
  const draft = draftOf(loaded, guid)

  if (!canRespond(draft, action)) return loaded

  const written = addReply(loaded.text, guid, replyOf(draft, action, time))

  if (Result.isFailure(written)) return { ...loaded, failure: written.failure }

  const drafts = Object.fromEntries(Object.entries(loaded.drafts).filter(([key]) => key !== guid))

  return {
    ...loaded,
    text: written.success.text,
    drafts,
    unsaved: true,
    failure: null,
    copy: null,
    github: { ...loaded.github, replying: loaded.github.replying.filter((kept) => kept !== guid) },
    vscode: { ...loaded.vscode, replying: loaded.vscode.replying.filter((kept) => kept !== guid) }
  }
}

export const onLoaded = (model: Model, change: (loaded: Loaded) => Model): Model => (isLoaded(model) ? change(model) : model)

export const withGithub =
  (change: (state: GithubState, loaded: Loaded) => GithubState) =>
  (model: Model): Model =>
    onLoaded(model, (loaded) => ({ ...loaded, github: change(loaded.github, loaded) }))

export const withVscode =
  (change: (state: VscodeState, loaded: Loaded) => VscodeState) =>
  (model: Model): Model =>
    onLoaded(model, (loaded) => ({ ...loaded, vscode: change(loaded.vscode, loaded) }))
