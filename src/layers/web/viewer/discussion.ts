import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import {
  allowedActions,
  canRespond,
  replyState,
  replyText,
  RESPONSE_ACTION_KINDS,
  type FindingState,
  type Reply,
  type ResponseActionKind,
  type ResponseInput
} from "../../../core/finding-response.ts"
import { stateOf, type Finding } from "../../../core/review-run.ts"
import { Time } from "./parts.ts"
import type { Texts } from "./texts.ts"

export const ResponseAction = Schema.Literals(RESPONSE_ACTION_KINDS)

export type ResponseAction = typeof ResponseAction.Type

export interface Draft {
  readonly author: string
  readonly text: string
}

export const responseOf = (draft: Draft, action: ResponseActionKind): ResponseInput => ({
  author: { name: draft.author.trim(), kind: "person" },
  action,
  text: draft.text.trim()
})

export const canRespondIn = (finding: Finding, draft: Draft, action: ResponseActionKind): boolean =>
  canRespond(stateOf(finding), responseOf(draft, action))

const asksReason = (state: FindingState): boolean => allowedActions(state).includes("dismiss")

interface DiscussionEvents<M> {
  readonly typed: (guid: string, text: string) => M
  readonly responded: (guid: string, action: ResponseActionKind) => M
  readonly enterAuthor: M
}

const ReplyItem = <M>(h: Html.H<M>, texts: Texts, reply: Reply, at: number) => {
  const state = replyState(reply)
  const text = replyText(reply)

  return h.li
    .key(`reply-${at}`)
    .class("reply")
    .children(
      h.p
        .class("reply-head")
        .children(
          h.strong(reply.author.name),
          reply.author.kind === "agent" ? ` · ${texts.agent}` : "",
          " · ",
          Time(h, reply.time),
          state === undefined ? "" : ` · ${texts.change[state]}`
        ),
      text === "" ? null : h.p.class("reply-text").children(text)
    )
}

const Hint = <M>(h: Html.H<M>, texts: Texts, id: string, named: boolean, state: FindingState, enterAuthor: M) => {
  if (!named) {
    return h.p
      .class("hint")
      .attr("id", id)
      .children(
        texts.needAuthor,
        " ",
        h.button.class("link").attrs({ type: "button" }).on("click", enterAuthor).children(texts.enterAuthor)
      )
  }

  return asksReason(state) ? h.p.class("hint").attr("id", id).children(texts.reasonHint) : null
}

export const Discussion = <M>(h: Html.H<M>, texts: Texts, finding: Finding, draft: Draft, events: DiscussionEvents<M>): View.Content<M> => {
  const state = stateOf(finding)
  const named = draft.author.trim() !== ""
  const hint = `hint-${finding.guid}`

  return h.div.class("discussion").children(
    finding.replies.length === 0
      ? null
      : h.ol.class("replies").children(finding.replies.map((reply, at) => ReplyItem(h, texts, reply, at))),
    h.textarea
      .attrs({ rows: "2", "aria-label": texts.replyText, "aria-describedby": named && !asksReason(state) ? undefined : hint })
      .value(draft.text)
      .on("input", ({ value }) => events.typed(finding.guid, value)),
    h.div.class("actions").children(
      allowedActions(state).map((action) =>
        h.button
          .key(action)
          .attrs({ type: "button" })
          .class(action === "comment" && "primary")
          .disabled(!canRespondIn(finding, draft, action))
          .on("click", events.responded(finding.guid, action))
          .children(texts.action[action])
      )
    ),
    Hint(h, texts, hint, named, state, events.enterAuthor)
  )
}
