import type { Html } from "effect/ui/html"
import { allowedActions, replyState, replyText, type FindingState, type Reply } from "../../../core/finding-response.ts"
import { stateOf, type Finding } from "../../../core/review-run.ts"
import { Time } from "./parts.ts"
import { canRespondIn, type Draft } from "./response-draft.ts"
import type { Texts } from "./texts.ts"
import { ViewerMessage } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const asksReason = (state: FindingState): boolean => allowedActions(state).includes("dismiss")

const popoverButton = (h: H, target: string, action: "toggle" | "hide") =>
  h.button.class("link").attrs({ type: "button", popovertarget: target, popovertargetaction: action })

const Versions = (h: H, texts: Texts, list: string, { author, versions = [] }: Reply) =>
  h.ol
    .class("versions")
    .attrs({ id: list, popover: "auto" })
    .children(
      versions
        .map(({ time, text }, at) => {
          const version = `${list}-${at}`
          const [beforeTime, afterTime] = texts.versionLabel(author.name, at, versions.length - 1)
          const label = [beforeTime, Time(h, time), afterTime]

          return h.li.key(version).children(
            popoverButton(h, version, "toggle").children(...label),
            h.div
              .class("versions")
              .attrs({ id: version, popover: "auto" })
              .children(
                h.p
                  .class("reply-head")
                  .children(
                    ...label,
                    " · ",
                    popoverButton(h, version, "hide").children(texts.back),
                    " · ",
                    popoverButton(h, list, "hide").children(texts.close)
                  ),
                h.p.class("reply-text").children(text)
              )
          )
        })
        .toReversed()
    )

const ReplyItem = (h: H, texts: Texts, reply: Reply, at: number) => {
  const state = replyState(reply)
  const text = replyText(reply)
  const versions = `versions-${reply.id}`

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
          state === undefined ? "" : ` · ${texts.change[state]}`,
          reply.versions === undefined ? "" : " · ",
          reply.versions === undefined ? null : popoverButton(h, versions, "toggle").children(texts.edited)
        ),
      text === "" ? null : h.p.class("reply-text").children(text),
      reply.versions === undefined ? null : Versions(h, texts, versions, reply)
    )
}

const Hint = (h: H, texts: Texts, id: string, named: boolean, state: FindingState) => {
  if (!named) {
    return h.p
      .class("hint")
      .attr("id", id)
      .children(
        texts.needAuthor,
        " ",
        h.button.class("link").attrs({ type: "button" }).on("click", ViewerMessage.ClickedEnterAuthor()).children(texts.enterAuthor)
      )
  }

  return asksReason(state) ? h.p.class("hint").attr("id", id).children(texts.reasonHint) : null
}

export const Discussion = (h: H, texts: Texts, finding: Finding, draft: Draft) => {
  const { guid } = finding
  const state = stateOf(finding)
  const named = draft.author.trim() !== ""
  const hint = `hint-${guid}`

  return h.div.class("discussion").children(
    finding.replies.length === 0
      ? null
      : h.ol.class("replies").children(finding.replies.map((reply, at) => ReplyItem(h, texts, reply, at))),
    h.textarea
      .attrs({ rows: "2", "aria-label": texts.replyText, "aria-describedby": named && !asksReason(state) ? undefined : hint })
      .value(draft.text)
      .on("input", ({ value }) => ViewerMessage.UpdatedReply({ guid, text: value })),
    h.div.class("actions").children(
      allowedActions(state).map((action) =>
        h.button
          .key(action)
          .attrs({ type: "button" })
          .class(action === "comment" && "primary")
          .disabled(!canRespondIn(finding, draft, action))
          .on("click", ViewerMessage.ClickedRespond({ guid, action }))
          .children(texts.action[action])
      )
    ),
    Hint(h, texts, hint, named, state)
  )
}
