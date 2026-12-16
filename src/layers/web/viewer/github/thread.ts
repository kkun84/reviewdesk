import { canRespond, Hint, type Draft } from "../discussion.ts"
import {
  FindingThread,
  lineSpan,
  ReplyButton,
  stateOf,
  Time,
  ViewerMessage,
  type H,
  type Loaded,
  type PlacedFinding,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { Avatar, ReplyTextarea, resolver, ThreadFix, threadComments, type ThreadComment } from "../thread-comments.ts"

const roleLabel = (texts: Texts, comment: ThreadComment): string | undefined =>
  ({ tool: texts.github.bot, agent: texts.agent, person: undefined })[comment.role]

const Comment = (h: H, texts: Texts, criterion: string, comment: ThreadComment) => {
  const label = roleLabel(texts, comment)

  return h.li
    .key(comment.key)
    .class("gh-comment")
    .children(
      Avatar(h, comment.author, comment.role),
      h.div
        .class("gh-comment-main")
        .children(
          h.p
            .class("gh-comment-head")
            .children(
              h.strong.class("gh-author").children(comment.author),
              label === undefined ? null : h.span.class("gh-label").children(label),
              " ",
              h.span.class("gh-muted").children(Time(h, comment.time)),
              comment.change === undefined ? null : h.span.class("gh-event").children(texts.change[comment.change])
            ),
          comment.level === undefined
            ? null
            : h.p
                .class("gh-finding-title")
                .children(
                  h.span.class(`gh-level level-${comment.level}`).children(texts.level[comment.level]),
                  " ",
                  h.strong(`[${criterion}]`)
                ),
          comment.text === "" ? null : h.p.class("gh-comment-body").children(comment.text)
        )
    )
}

const ReplyForm = (h: H, texts: Texts, guid: string, draft: Draft, hint: string | undefined, open: boolean) =>
  open
    ? h.div.class("gh-reply-form").children(
        ReplyTextarea(h, texts, {
          guid,
          text: draft.text,
          hint,
          rows: 4,
          className: "gh-reply-box",
          onKey: ({ key }) => (key === "Escape" ? ViewerMessage.CancelledGithubReply({ guid }) : undefined)
        }),
        h.div.class("gh-form-actions").children(
          h.button
            .class("gh-btn")
            .attrs({ type: "button" })
            .on("click", ViewerMessage.CancelledGithubReply({ guid }))
            .children(texts.github.cancel),
          h.button
            .class("gh-btn gh-btn-primary")
            .attrs({ type: "button" })
            .disabled(!canRespond(draft, "reply"))
            .on("click", ViewerMessage.ClickedRespond({ guid, action: "reply" }))
            .children(texts.github.comment)
        )
      )
    : h.div
        .class("gh-reply")
        .children(
          Avatar(h, draft.author === "" ? "?" : draft.author, "person"),
          h.button
            .ref(ReplyButton.at(guid))
            .class("gh-reply-prompt")
            .attrs({ type: "button" })
            .on("click", ViewerMessage.OpenedGithubReply({ guid }))
            .children(texts.github.replyPrompt)
        )

const Footer = (h: H, texts: Texts, guid: string, draft: Draft, open: boolean) =>
  h.div.class("gh-thread-footer").children(
    open
      ? [
          h.button
            .key("resolve")
            .class("gh-btn gh-btn-sm")
            .attrs({ type: "button" })
            .disabled(!canRespond(draft, "completed"))
            .on("click", ViewerMessage.ClickedRespond({ guid, action: "completed" }))
            .children(texts.github.resolve),
          h.button
            .key("not-planned")
            .class("gh-btn gh-btn-sm")
            .attrs({ type: "button" })
            .disabled(!canRespond(draft, "not_planned"))
            .on("click", ViewerMessage.ClickedRespond({ guid, action: "not_planned" }))
            .children(texts.action.not_planned)
        ]
      : h.button
          .key("unresolve")
          .class("gh-btn gh-btn-sm")
          .attrs({ type: "button" })
          .disabled(!canRespond(draft, "open"))
          .on("click", ViewerMessage.ClickedRespond({ guid, action: "open" }))
          .children(texts.github.unresolve)
  )

const ResolvedBar = (h: H, texts: Texts, guid: string, name: string, shown: boolean) =>
  h.button
    .class("gh-resolved-bar")
    .attrs({ type: "button", "aria-expanded": shown ? "true" : "false", "aria-controls": `gh-thread-body-${guid}` })
    .on("click", ViewerMessage.ToggledGithubResolved({ guid }))
    .children(h.span.class("gh-chevron").attr("aria-hidden", "true"), texts.github.resolvedBy(name))

export const GithubThread = (h: H, texts: Texts, run: ReviewRun, placed: PlacedFinding, loaded: Loaded) => {
  const { finding } = placed
  const { guid } = finding
  const open = stateOf(finding) === "open"
  const draft: Draft = { author: loaded.author, text: loaded.drafts[guid] ?? "" }
  const shown = open || loaded.github.shown.includes(guid)
  const span = lineSpan(finding.region)
  const hint = `gh-hint-${guid}`
  const named = draft.author.trim() !== ""

  return h.article
    .key(guid)
    .ref(FindingThread.at(guid))
    .class("gh-thread", !open && "gh-resolved", `level-${finding.level}`)
    .attrs({ tabindex: "-1", "aria-label": texts.github.commentOn(span.startLine, span.endLine) })
    .children(
      open ? null : ResolvedBar(h, texts, guid, resolver(finding) ?? "", shown),
      shown &&
        h.div
          .attr("id", `gh-thread-body-${guid}`)
          .children(
            h.ol
              .class("gh-comments")
              .children(threadComments(run, texts, placed).map((comment) => Comment(h, texts, placed.criterion, comment))),
            ThreadFix(h, texts, run, finding, loaded),
            ReplyForm(h, texts, guid, draft, named && !open ? undefined : hint, loaded.github.replying.includes(guid)),
            Footer(h, texts, guid, draft, open),
            named && !open ? null : Hint(h, texts, hint, named, stateOf(finding), ViewerMessage.ClickedEnterAuthor())
          )
    )
}
