import { ACTIONS, canRespond, Hint, type Draft } from "../discussion.ts"
import { ActionLabel } from "./action-label.ts"
import {
  FindingThread,
  lineSpan,
  ReplyButton,
  stateOf,
  ViewerMessage,
  type FindingState,
  type H,
  type Loaded,
  type Message,
  type PlacedFinding,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { ReplyTextarea, ThreadFix, threadComments, type ThreadComment } from "../thread-comments.ts"
import { fromNow } from "./from-now.ts"
import { Codicon } from "./icon.ts"
import { autoHeight, heightRange, SCROLLBAR_WIDTH, type Rect } from "./placement.ts"
import { sizeOf, type DragMode, type Frame, type Measure } from "./state.ts"

const SASHES: ReadonlyArray<Exclude<DragMode, "move">> = ["n", "e", "s", "w"]

const NUDGE = 16

const NUDGE_FAST = 64

const NUDGES = new Map<string, readonly [number, number]>([
  ["ArrowLeft", [-1, 0]],
  ["ArrowRight", [1, 0]],
  ["ArrowUp", [0, -1]],
  ["ArrowDown", [0, 1]]
])

const commentLabel = (texts: Texts, comment: ThreadComment, state: FindingState): string =>
  comment.level === undefined
    ? [comment.role === "agent" ? texts.agent : "", comment.change === undefined ? "" : texts.change[comment.change]]
        .filter((part) => part !== "")
        .join(" · ")
    : `${texts.level[comment.level]} · ${texts.state[state]}`

const Comment = (h: H, texts: Texts, comment: ThreadComment, state: FindingState, now: string | null) =>
  h.li
    .key(comment.key)
    .class("review-comment")
    .children(
      h.span.class("avatar-container").children(Codicon(h, "account", "comment-avatar-default")),
      h.div.class("review-comment-contents").children(
        h.p.class("comment-title").children(
          h.strong.class("author").children(comment.author),
          h.time
            .class("timestamp")
            .attrs({ datetime: comment.time, title: new Date(comment.time).toLocaleString(texts.language) })
            .children(now === null ? new Date(comment.time).toLocaleString(texts.language) : fromNow(comment.time, now, texts.language)),
          h.span.class("isPending").children(commentLabel(texts, comment, state))
        ),
        comment.text === "" ? null : h.p.class("comment-body").children(comment.text)
      )
    )

const replyKey =
  (guid: string) =>
  ({ key, ctrl, meta }: { readonly key: string; readonly ctrl: boolean; readonly meta: boolean }): Message | undefined => {
    if (key === "Escape") return ViewerMessage.ClosedVscodeReply({ guid })

    return key === "Enter" && (ctrl || meta) ? ViewerMessage.ClickedRespond({ guid, action: "reply" }) : undefined
  }

const ReplyArea = (h: H, texts: Texts, guid: string, draft: Draft, state: FindingState, replying: boolean, hint: string | undefined) =>
  h.div.class("comment-form-container", replying && "expand").children(
    replying
      ? [
          ReplyTextarea(h, texts, {
            guid,
            text: draft.text,
            hint,
            rows: 4,
            className: "vs-reply-box",
            onKey: replyKey(guid),
            placeholder: texts.vscode.placeholder
          }),
          h.div
            .key("actions")
            .class("form-actions")
            .children(
              ACTIONS[state].toReversed().map((action) =>
                h.button
                  .key(action)
                  .class("monaco-button", action !== "reply" && "secondary")
                  .attrs({ type: "button" })
                  .disabled(!canRespond(draft, action))
                  .on("click", ViewerMessage.ClickedRespond({ guid, action }))
                  .children(texts.action[action])
              )
            )
        ]
      : h.button
          .ref(ReplyButton.at(guid))
          .class("review-thread-reply-button")
          .attrs({ type: "button" })
          .on("click", ViewerMessage.OpenedVscodeReply({ guid }))
          .children(texts.vscode.replyPrompt)
  )

interface WidgetPlace {
  readonly rect: Rect | undefined
  readonly codeTop: number
  readonly measure: Measure | undefined
  readonly others?: Frame["others"]
}

const NO_BOX = { width: 320, natural: 320, height: 150, head: 31, fixed: 110, comments: 40 }

const frameOf = (guid: string, place: WidgetPlace): Frame | undefined => {
  const { measure } = place

  if (measure === undefined) return undefined

  const box = measure.boxes[guid] ?? NO_BOX
  const range = heightRange(box, measure.height)

  return {
    ...(place.rect ?? { left: 0, top: 0, width: box.width, height: box.height }),
    codeTop: place.codeTop,
    minLeft: measure.contentLeft,
    maxRight: measure.width - SCROLLBAR_WIDTH,
    viewTop: measure.scrollTop,
    viewHeight: measure.height,
    headHeight: box.head,
    documentHeight: Math.max(measure.height, measure.scrollHeight, ...measure.rows.map((row) => row.bottom)),
    minHeight: range.min,
    maxHeight: range.max,
    docked: place.rect === undefined,
    others: (place.others ?? []).filter((other) => other.guid !== guid)
  }
}

const grab =
  (guid: string, mode: DragMode, frame: Frame | undefined) =>
  ({ button, x, y }: { readonly button: number; readonly x: number; readonly y: number }): Message | undefined =>
    button === 0 && frame !== undefined ? ViewerMessage.GrabbedVscodeWidget({ guid, mode, x, y, from: frame }) : undefined

const nudgeKey =
  (guid: string, frame: Frame | undefined) =>
  ({ key, shift }: { readonly key: string; readonly shift: boolean }): Message | undefined => {
    const nudge = NUDGES.get(key)

    if (frame === undefined) return undefined

    if (key === "Home") return ViewerMessage.ResetVscodeWidget({ guid, docked: frame.docked })

    if (nudge === undefined || frame.docked) return undefined

    const step = shift ? NUDGE_FAST : NUDGE

    return ViewerMessage.NudgedVscodeWidget({ guid, x: nudge[0] * step, y: nudge[1] * step, from: frame })
  }

const Sash = (h: H, guid: string, mode: Exclude<DragMode, "move">, frame: Frame | undefined) =>
  h.span
    .key(`sash-${mode}`)
    .class("vs-sash", `vs-sash-${mode}`)
    .attr("aria-hidden", "true")
    .on("pointerdown", grab(guid, mode, frame), { capturePointer: true, preventDefault: true })

const Head = (h: H, texts: Texts, placed: PlacedFinding, open: boolean, frame: Frame | undefined) => {
  const { guid } = placed.finding
  const movable = frame !== undefined && !frame.docked

  return h.div
    .class("head")
    .on("pointerdown", grab(guid, "move", movable ? frame : undefined), { capturePointer: true })
    .on("dblclick", () => (frame === undefined ? undefined : ViewerMessage.ResetVscodeWidget({ guid, docked: frame.docked })))
    .children(
      h.h3
        .class("review-title")
        .attrs({ tabindex: movable ? "0" : undefined, "aria-describedby": movable ? "vs-move-hint" : undefined })
        .on("keydown", nudgeKey(guid, frame), { preventDefault: true })
        .children(Codicon(h, "comment", "comment-thread-title-icon"), h.span.class("filename").children(placed.criterion)),
      h.div
        .class("review-actions")
        .attrs({ role: "toolbar", "aria-label": texts.vscode.editorActions })
        .on("pointerdown", ViewerMessage.FocusedVscodeWidget({ guid }))
        .children(
          open ? null : ActionLabel(h, texts.action.open, "debug-restart", ViewerMessage.ClickedRespond({ guid, action: "open" })),
          ActionLabel(h, texts.vscode.openCriterion, "book", ViewerMessage.OpenedVscodeCriterion({ id: placed.finding.criterionId })),
          ActionLabel(h, texts.vscode.collapse, "close", ViewerMessage.ToggledVscodeThread({ guid }))
        )
    )
}

export const Widget = (h: H, texts: Texts, run: ReviewRun, placed: PlacedFinding, loaded: Loaded, place: WidgetPlace) => {
  const { finding } = placed
  const { guid } = finding
  const state = stateOf(finding)
  const vscode = loaded.vscode
  const draft: Draft = { author: loaded.author, text: loaded.drafts[guid] ?? "" }
  const named = draft.author.trim() !== ""
  const hint = named && state !== "open" ? undefined : `vs-hint-${guid}`
  const comments = threadComments(run, texts, placed)
  const span = lineSpan(finding.region)
  const floating = place.rect !== undefined
  const frame = frameOf(guid, place)
  const dragging = vscode.drag?.guid === guid
  const size = sizeOf(vscode, guid)
  const chosenHeight = floating ? size.height : size.dockedHeight
  const maxAuto = place.measure === undefined ? undefined : `${autoHeight(place.measure.height)}px`

  return h.article
    .key(guid)
    .ref(FindingThread.at(guid))
    .class(
      "comment-thread-floating-widget",
      floating ? "floating" : "docked",
      state === "open" ? "unresolved" : "resolved",
      vscode.front === guid && "front",
      dragging && "dragging"
    )
    .style({
      ...(place.rect === undefined ? {} : { left: `${place.rect.left}px`, top: `${place.rect.top}px`, width: `${place.rect.width}px` }),
      ...(chosenHeight === null ? { maxHeight: maxAuto } : { height: `${chosenHeight}px` })
    })
    .attrs({
      "data-thread": guid,
      tabindex: "-1",
      "aria-label": texts.vscode.thread(comments.length, span.startLine, span.endLine, placed.criterion)
    })
    .on("focusin", ViewerMessage.FocusedVscodeWidget({ guid }))
    .on("pointerdown", ViewerMessage.FocusedVscodeWidget({ guid }))
    .on("pointermove", ({ x, y }) => (dragging ? ViewerMessage.DraggedVscodeWidget({ x, y }) : undefined))
    .on("pointerup", () => (dragging ? ViewerMessage.DroppedVscodeWidget() : undefined))
    .on("pointercancel", () => (dragging ? ViewerMessage.DroppedVscodeWidget() : undefined))
    .children(
      floating ? SASHES.map((mode) => Sash(h, guid, mode, frame)) : Sash(h, guid, "s", frame),
      h.div
        .class("review-widget")
        .children(
          Head(h, texts, placed, state === "open", frame),
          h.div
            .class("body")
            .children(
              h.ol.class("comments-container").children(comments.map((comment) => Comment(h, texts, comment, state, vscode.now))),
              ThreadFix(h, texts, run, finding, loaded),
              ReplyArea(h, texts, guid, draft, state, vscode.replying.includes(guid), hint),
              hint === undefined ? null : Hint(h, texts, hint, named, state, ViewerMessage.ClickedEnterAuthor())
            )
        )
    )
}
