import type { Html } from "effect/ui/html"
import { allowedActions, replyState, replyText, type FindingState, type Reply } from "../../../core/finding-response.ts"
import { CLOSED_HISTORY, historyOf, type History, type HistoryView } from "../../../core/reply-history.ts"
import { stateOf, type Finding } from "../../../core/review-run.ts"
import { Time } from "./parts.ts"
import { canRespondIn, type Draft } from "./response-draft.ts"
import type { Texts } from "./texts.ts"
import { ViewerMessage, type Loaded } from "./viewer-model.ts"

type H = Html.H<typeof ViewerMessage.Type>

const asksReason = (state: FindingState): boolean => allowedActions(state).includes("dismiss")

const historyButton = (h: H, id: string, view: HistoryView) =>
  h.button.class("link").attrs({ type: "button" }).on("click", ViewerMessage.ChangedHistory({ id, view }))

const Versions = (h: H, texts: Texts, id: string, { editCount, rows }: History) =>
  h.div.class("versions").children(
    h.p.class("reply-head").children(texts.editCount(editCount)),
    h.ol.children(
      rows.map(({ time, shown, view }, at) =>
        h.li.key(`version-${at}`).children(
          historyButton(h, id, view)
            .attrs({ "aria-current": shown ? "true" : undefined })
            .children(Time(h, time))
        )
      )
    )
  )

const ReplyItem = (h: H, texts: Texts, reply: Reply, history: History | undefined, at: number) => {
  const state = replyState(reply)
  const text = history?.text ?? replyText(reply)

  return h.li
    .key(`reply-${at}`)
    .class("reply")
    .children(
      h.p.class("reply-head").children(
        h.strong(reply.author.name),
        reply.author.kind === "agent" ? ` · ${texts.agent}` : "",
        " · ",
        Time(h, reply.time),
        state === undefined ? "" : ` · ${texts.change[state]}`,
        history === undefined ? "" : " · ",
        history === undefined
          ? null
          : historyButton(h, reply.id, history.toggled)
              .attrs({ "aria-expanded": history.open ? "true" : "false" })
              .children(`${texts.editHistory} ${history.open ? "▴" : "▾"}`)
      ),
      history?.open === true ? Versions(h, texts, reply.id, history) : null,
      history?.pastTime === undefined
        ? null
        : h.p
            .class("reply-head")
            .children(Time(h, history.pastTime), " · ", historyButton(h, reply.id, history.latestShown).children(texts.showLatestVersion)),
      text === "" ? null : h.p.class("reply-text").children(text)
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

export const Discussion = (h: H, texts: Texts, finding: Finding, draft: Draft, histories: Loaded["histories"]) => {
  const { guid } = finding
  const state = stateOf(finding)
  const named = draft.author.trim() !== ""
  const hint = `hint-${guid}`

  return h.div.class("discussion").children(
    finding.replies.length === 0
      ? null
      : h.ol.class("replies").children(
          finding.replies.map((reply, at) => {
            const history = reply.versions === undefined ? undefined : historyOf(reply, histories[reply.id] ?? CLOSED_HISTORY)

            return ReplyItem(h, texts, reply, history, at)
          })
        ),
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
