import { Schema } from "effect"
import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { stateOf, type Finding, type FindingState, type Reply } from "../../../core/review-run.ts"
import { localTimeLabel } from "../../../core/run-view.ts"
import type { Texts } from "./texts.ts"

export const ResponseAction = Schema.Literals(["reply", "completed", "not_planned", "open"])

export type ResponseAction = typeof ResponseAction.Type

export interface Draft {
  readonly author: string
  readonly text: string
}

export const canRespond = (draft: Draft, action: ResponseAction): boolean =>
  draft.author.trim() !== "" && (action === "completed" || action === "open" || draft.text.trim() !== "")

export const replyOf = (draft: Draft, action: ResponseAction, time: string): Reply => ({
  time,
  author: { name: draft.author.trim(), kind: "person" },
  text: draft.text.trim(),
  ...(action === "reply" ? {} : { state: action })
})

const ACTIONS: Readonly<Record<FindingState, ReadonlyArray<ResponseAction>>> = {
  open: ["reply", "completed", "not_planned"],
  completed: ["reply", "open"],
  not_planned: ["reply", "open"]
}

export interface DiscussionEvents<M> {
  readonly typed: (guid: string, text: string) => M
  readonly responded: (guid: string, action: ResponseAction) => M
}

const ReplyItem = <M>(h: Html.H<M>, texts: Texts, reply: Reply, at: number) =>
  h.li
    .key(`reply-${at}`)
    .class("reply")
    .children(
      h.p
        .class("reply-head")
        .children(
          [
            reply.author.name,
            ...(reply.author.kind === "agent" ? [texts.agent] : []),
            localTimeLabel(new Date(reply.time)),
            ...(reply.state === undefined ? [] : [texts.change[reply.state]])
          ].join(" · ")
        ),
      reply.text === "" ? null : h.p.class("reply-text").children(reply.text)
    )

export const Discussion = <M>(h: Html.H<M>, texts: Texts, finding: Finding, draft: Draft, events: DiscussionEvents<M>): View.Content<M> => {
  const state = stateOf(finding)

  return h.div.class("discussion").children(
    h.p.class(`state state-${state}`).children(texts.state[state]),
    finding.replies.length === 0
      ? null
      : h.ol.class("replies").children(finding.replies.map((reply, at) => ReplyItem(h, texts, reply, at))),
    h.textarea
      .attrs({ rows: "2", "aria-label": texts.replyText, placeholder: texts.replyPlaceholder })
      .value(draft.text)
      .on("input", ({ value }) => events.typed(finding.guid, value)),
    h.div
      .class("actions")
      .children(
        ACTIONS[state].map((action) =>
          h.button
            .key(action)
            .attrs({ type: "button" })
            .disabled(!canRespond(draft, action))
            .on("click", events.responded(finding.guid, action))
            .children(texts.action[action])
        )
      ),
    draft.author.trim() === "" ? h.p.class("hint").children(texts.needAuthor) : null
  )
}
