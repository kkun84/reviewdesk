import type { Html } from "effect/ui/html"
import { FixView } from "./fix-view.ts"
import {
  CopyTarget,
  isFixCopy,
  ReplyBox,
  stateOf,
  ViewerMessage,
  type Finding,
  type FindingState,
  type H,
  type Level,
  type Loaded,
  type Message,
  type PlacedFinding,
  type ReviewRun,
  type Texts
} from "./kit.ts"

export interface ThreadComment {
  readonly key: string
  readonly author: string
  readonly role: "tool" | "agent" | "person"
  readonly time: string
  readonly text: string
  readonly level?: Level
  readonly change?: FindingState
}

export const threadComments = (run: ReviewRun, texts: Texts, placed: PlacedFinding): ReadonlyArray<ThreadComment> => [
  {
    key: "finding",
    author: run.tool.name,
    role: "tool",
    time: run.endTime,
    text: placed.outOfRange ? `${texts.outOfRange(placed.finding.region.startLine)}\n\n${placed.finding.message}` : placed.finding.message,
    level: placed.finding.level
  },
  ...placed.finding.replies.map((reply, at): ThreadComment => ({
    key: `reply-${at}`,
    author: reply.author.name,
    role: reply.author.kind === "agent" ? "agent" : "person",
    time: reply.time,
    text: reply.text,
    ...(reply.state === undefined ? {} : { change: reply.state })
  }))
]

export const resolver = (finding: Finding): string | undefined =>
  stateOf(finding) === "open" ? undefined : finding.replies.findLast((reply) => reply.state !== undefined)?.author.name

export const Avatar = <M>(h: Html.H<M>, name: string, role: ThreadComment["role"]) =>
  h.span
    .class("avatar", `avatar-${role}`)
    .attr("aria-hidden", "true")
    .children(Array.from(name.trim())[0]?.toUpperCase() ?? "?")

interface KeyInfo {
  readonly key: string
  readonly ctrl: boolean
  readonly meta: boolean
}

interface ReplyBoxOptions {
  readonly guid: string
  readonly text: string
  readonly hint: string | undefined
  readonly rows: number
  readonly className: string
  readonly onKey: (key: KeyInfo) => Message | undefined
  readonly placeholder?: string
}

export const ReplyTextarea = (h: H, texts: Texts, options: ReplyBoxOptions) =>
  h.textarea
    .ref(ReplyBox.at(options.guid))
    .class(options.className)
    .attrs({
      rows: String(options.rows),
      "aria-label": texts.replyText,
      "aria-describedby": options.hint,
      placeholder: options.placeholder
    })
    .value(options.text)
    .on("input", ({ value }) => ViewerMessage.UpdatedReply({ guid: options.guid, text: value }))
    .on("keydown", options.onKey)

export const ThreadFix = (h: H, texts: Texts, run: ReviewRun, finding: Finding, loaded: Loaded) =>
  FixView(h, texts, run, finding, {
    copied: loaded.copy?.result === "copied" && isFixCopy(loaded.copy.target, finding.guid),
    copy: ViewerMessage.ClickedCopy({ target: CopyTarget.Fix({ guid: finding.guid }) })
  })
