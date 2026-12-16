import type { Html } from "effect/ui/html"
import type { Message } from "./viewer-model.ts"

export type H = Html.H<Message>

export { lineSpan, requiresAction, stateOf } from "../../../core/review-run.ts"

export type { DiffStatus, Finding, FindingState, Level, ReviewRun } from "../../../core/review-run.ts"

export { fileDescription, filesWithFindings, subjectLabel } from "../../../core/run-view.ts"

export type { PlacedFinding } from "../../../core/run-view.ts"

export { Icon, type IconName } from "./icons.ts"

export { Reason, Time } from "./parts.ts"

export * from "./refs.ts"

export type { Texts } from "./texts.ts"

export { CopyTarget, isFixCopy, ViewerMessage, type Loaded, type Message } from "./viewer-model.ts"

export { CopyText, ExpireCopyNotice, StampReply } from "./viewer-commands.ts"

export { MeasureEditor } from "./vscode/measure.ts"

export type { Measure } from "./vscode/state.ts"
