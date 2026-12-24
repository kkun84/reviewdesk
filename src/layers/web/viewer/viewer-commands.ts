import { Context, DateTime, Effect, Result, Schema } from "effect"
import { Command, Component, Subscription } from "effect/ui"
import { HtmlFiles, HtmlSubscription } from "effect/ui/html"
import { REPLY_ID_BYTES, replyIdFrom } from "../../../core/replies.ts"
import { decodeText } from "../../../core/text.ts"
import { ResponseAction } from "./response-draft.ts"
import { FileProblem, FilePurpose } from "./viewer-files.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

export const Clipboard = Context.Reference<Pick<Navigator["clipboard"], "readText" | "writeText">>("reviewdesk/Clipboard", {
  defaultValue: () => ({
    readText: () => navigator.clipboard.readText(),
    writeText: (text) => navigator.clipboard.writeText(text)
  })
})

export const CopyText = Command.make(
  "reviewdesk/CopyText",
  { args: { text: Schema.String, target: CopyTarget, revision: Schema.Int } },
  ({ text, target, revision }) =>
    Clipboard.use((clipboard) => Effect.tryPromise({ try: () => clipboard.writeText(text), catch: () => "not copied" })).pipe(
      Effect.match({
        onSuccess: () => ViewerMessage.Copied({ target, revision }),
        onFailure: () => ViewerMessage.FailedCopy({ target })
      })
    )
)

export const ReadClipboard = Command.make("reviewdesk/ReadClipboard", {}, () =>
  Clipboard.use((clipboard) => Effect.tryPromise({ try: () => clipboard.readText(), catch: () => "not read" })).pipe(
    Effect.match({ onSuccess: (text) => ViewerMessage.ReadClipboard({ text }), onFailure: () => ViewerMessage.FailedReadClipboard() })
  )
)

const COPY_NOTICE_SHOWN = "4 seconds"

export const ExpireCopyNotice = Command.make("reviewdesk/ExpireCopyNotice", { mode: "switch" }, () =>
  Effect.as(Effect.sleep(COPY_NOTICE_SHOWN), ViewerMessage.ExpiredCopyNotice())
)

const readResultText = (file: File): Effect.Effect<string, FileProblem> =>
  Effect.tryPromise({ try: () => file.arrayBuffer(), catch: () => FileProblem.Unreadable({ name: file.name }) }).pipe(
    Effect.flatMap((buffer) =>
      Result.match(decodeText(new Uint8Array(buffer)), {
        onFailure: () => Effect.fail(FileProblem.NotUtf8({ name: file.name })),
        onSuccess: (text) => Effect.succeed(text)
      })
    )
  )

export const ReadResultFile = Command.make(
  "reviewdesk/ReadResultFile",
  { args: { file: Schema.instanceOf(File), purpose: FilePurpose }, mode: "switch" },
  ({ file, purpose }) =>
    readResultText(file).pipe(
      Effect.match({
        onFailure: (problem) => ViewerMessage.FailedReadFile({ problem, purpose }),
        onSuccess: (text) => ViewerMessage.ReadFile({ name: file.name, text, purpose })
      })
    )
)

export const DownloadResult = Command.make(
  "reviewdesk/DownloadResult",
  { args: { text: Schema.String, name: Schema.String } },
  ({ text, name }) => Effect.as(HtmlFiles.download(new File([text], name, { type: "application/sarif+json" })), Component.noop)
)

export const StampReply = Command.make(
  "reviewdesk/StampReply",
  { args: { guid: Schema.String, action: ResponseAction } },
  ({ guid, action }) =>
    Effect.gen(function* () {
      const now = yield* DateTime.now
      const id = yield* Effect.sync(() => replyIdFrom([...crypto.getRandomValues(new Uint8Array(REPLY_ID_BYTES))]))

      return ViewerMessage.Stamped({ guid, action, id, time: DateTime.formatIso(now) })
    })
)

export const LEAVE_GUARD = "reviewdesk/LeaveGuard"

export const LeaveGuard: Subscription.Subscription<never> = Subscription.direct(LEAVE_GUARD, undefined, null, (context) =>
  Context.get(context, HtmlSubscription.GlobalEvents).listen("window", "beforeunload", { capture: false }, (_event, preventDefault) => {
    preventDefault()
  })
)
