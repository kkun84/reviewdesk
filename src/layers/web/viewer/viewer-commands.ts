import { Context, DateTime, Effect, Schedule, Schema, Stream } from "effect"
import { Command, Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { findingViews } from "../../../core/replies.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import { ResponseAction } from "./discussion.ts"
import { parseOnce } from "./parse-once.ts"
import type { Texts } from "./texts.ts"
import { CopyTarget, isLoaded, ViewerMessage, type Model } from "./viewer-model.ts"

type CopyTarget = typeof CopyTarget.Type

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

const CLOCK = "swarm-review/Clock"

export const Clock: Subscription.Subscription<typeof ViewerMessage.Type> = Subscription.make(
  CLOCK,
  Stream.fromEffectSchedule(
    Effect.map(DateTime.now, (now) => ViewerMessage.Ticked({ time: DateTime.formatIso(now) })),
    Schedule.spaced("30 seconds")
  )
)

export const LEAVE_GUARD = "swarm-review/LeaveGuard"

export const LeaveGuard: Subscription.Subscription<never> = Subscription.direct(LEAVE_GUARD, undefined, null, (context) =>
  Context.get(context, HtmlSubscription.GlobalEvents).listen("window", "beforeunload", { capture: false }, (_event, preventDefault) => {
    preventDefault()
  })
)

export const pageTitle = (texts: Texts, model: Model): string => {
  const parsed = isLoaded(model) ? parseOnce(model.text) : undefined

  return parsed?.ok === true ? texts.pageTitle(subjectLabel(parsed.run)) : texts.title
}

const tableOf = (text: string): string => {
  const parsed = parseOnce(text)

  return parsed.ok ? toTsv(findingTable(findingViews(parsed.run))) : ""
}

const fixLinesOf = (text: string, guid: string): string => {
  const parsed = parseOnce(text)
  const fix = parsed.ok ? parsed.run.findings.find((finding) => finding.guid === guid)?.fix : undefined

  return fix === undefined ? "" : fix.lines.join("\n")
}

export const copied = (text: string, target: CopyTarget): string =>
  CopyTarget.match(target, { Result: () => text, Table: () => tableOf(text), Fix: ({ guid }) => fixLinesOf(text, guid) })
