import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import { fixDiff } from "../../../core/fix.ts"
import { replyState, replyText, type FindingState, type Reply } from "../../../core/finding-response.ts"
import { localTimeLabelToSecond } from "../../../core/local-time.ts"
import { CLOSED_HISTORY, historyOf, type History, type HistoryView } from "../../../core/reply-history.ts"
import { criterionOf, lineSpan, stateOf, type Finding, type Level, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, type NumberedFinding, type PlacedFinding, type TextRange } from "../../../core/run-view.ts"
import { isMine } from "../author.ts"

export interface FindingTarget {
  readonly source: string
  readonly folder: string | undefined
  readonly guid: string
  readonly run: ReviewRun
}

const toRange = (range: TextRange): vscode.Range =>
  new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter)

const LEVEL_COLORS: ReadonlyArray<readonly [level: Level, color: string]> = [
  ["error", "editorError.foreground"],
  ["warning", "editorWarning.foreground"],
  ["note", "editorInfo.foreground"]
]

interface RangeDecorations {
  readonly disposable: vscode.Disposable
  readonly show: (editor: vscode.TextEditor, placed: ReadonlyArray<PlacedFinding>) => void
}

export const rangeDecorations = (): RangeDecorations => {
  const types = LEVEL_COLORS.map(
    ([level, color]) =>
      [
        level,
        vscode.window.createTextEditorDecorationType({
          backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
          borderColor: new vscode.ThemeColor(color),
          borderStyle: "none none dotted none",
          borderWidth: "1px"
        })
      ] as const
  )

  return {
    disposable: vscode.Disposable.from(...types.map(([, type]) => type)),
    show: (editor, placed) => {
      for (const [level, type] of types) {
        editor.setDecorations(
          type,
          placed.filter((item) => item.finding.level === level).map((item) => toRange(item.range))
        )
      }
    }
  }
}

const levelLabel = (finding: Finding): string =>
  ({ error: vscode.l10n.t("Error"), warning: vscode.l10n.t("Warning"), note: vscode.l10n.t("Note") })[finding.level]

const stateLabel = (state: FindingState): string =>
  ({
    open: vscode.l10n.t({ message: "Open", comment: "finding state" }),
    completed: vscode.l10n.t("Closed as completed"),
    not_planned: vscode.l10n.t("Closed as not planned")
  })[state]

const changeLabel = (state: FindingState): string =>
  ({
    open: vscode.l10n.t("Reopened"),
    completed: vscode.l10n.t({ message: "Closed as completed", comment: "state change" }),
    not_planned: vscode.l10n.t({ message: "Closed as not planned", comment: "state change" })
  })[state]

const withFix = (body: vscode.MarkdownString, run: ReviewRun, finding: Finding): vscode.MarkdownString =>
  finding.fix === undefined
    ? body
    : body
        .appendText(`\n\n${vscode.l10n.t("Suggested change: {0}", finding.fix.description)}\n`)
        .appendCodeblock(fixDiff(artifactContents(run, finding.artifactIndex), lineSpan(finding.region), finding.fix).join("\n"), "diff")

const findingComment = (run: ReviewRun, placed: PlacedFinding): vscode.Comment => {
  const { finding } = placed

  return {
    author: { name: run.tool.name },
    body: withFix(new vscode.MarkdownString().appendText(finding.message), run, finding),
    mode: vscode.CommentMode.Preview,
    label: `${levelLabel(finding)} · ${stateLabel(stateOf(finding))}`,
    timestamp: new Date(run.endTime)
  }
}

const plainText = (text: string): string => new vscode.MarkdownString("", true).appendText(text).value.replaceAll("<", "&lt;")

export const SHOW_HISTORY_COMMAND = "reviewdesk.showReplyHistory"

const historyLink = (label: string, id: string, view: HistoryView): string =>
  `[${label}](command:${SHOW_HISTORY_COMMAND}?${encodeURIComponent(JSON.stringify([{ id, view }]))})`

const timeLabel = (time: string): string => localTimeLabelToSecond(new Date(time))

const historyList = (id: string, rows: History["rows"]): string =>
  rows
    .map(({ time, shown, view }) => (shown ? `$(check) **${timeLabel(time)}**` : `$(blank) ${historyLink(timeLabel(time), id, view)}`))
    .join("  \n")

const historyLines = (id: string, history: History): ReadonlyArray<string> => {
  const { open, toggled, rows, pastTime, latestShown } = history

  return [
    historyLink(`${vscode.l10n.t("Edit history")} ${open ? "▴" : "▾"}`, id, toggled),
    ...(open ? [historyList(id, rows), "---"] : []),
    ...(pastTime === undefined ? [] : [`${timeLabel(pastTime)} · ${historyLink(vscode.l10n.t("Show latest version"), id, latestShown)}`])
  ]
}

const replyBody = (reply: Reply, view: HistoryView): vscode.MarkdownString => {
  if (reply.versions === undefined) return new vscode.MarkdownString(plainText(replyText(reply)), true)

  const history = historyOf(reply, view)
  const body = new vscode.MarkdownString([...historyLines(reply.id, history), plainText(history.text)].join("\n\n"), true)
  body.isTrusted = { enabledCommands: [SHOW_HISTORY_COMMAND] }

  return body
}

const EDITABLE = "editable"

const replyLabels = (reply: Reply): ReadonlyArray<string> => {
  const state = replyState(reply)

  return [...(reply.author.kind === "agent" ? [vscode.l10n.t("Agent")] : []), ...(state === undefined ? [] : [changeLabel(state)])]
}

const commentedReplies = new WeakMap<vscode.Comment, Reply>()

export const replyOf = (comment: vscode.Comment): Reply | undefined => commentedReplies.get(comment)

const historyViews = new WeakMap<vscode.Comment, HistoryView>()

const historyViewOf = (comment?: vscode.Comment): HistoryView =>
  (comment === undefined ? undefined : historyViews.get(comment)) ?? CLOSED_HISTORY

const replyComment = (reply: Reply, view: HistoryView, editable: boolean): vscode.Comment => {
  const comment: vscode.Comment = {
    author: { name: reply.author.name },
    body: replyBody(reply, view),
    mode: vscode.CommentMode.Preview,
    ...(editable ? { contextValue: EDITABLE } : {}),
    label: replyLabels(reply).join(" · "),
    timestamp: new Date(reply.time)
  }

  commentedReplies.set(comment, reply)
  historyViews.set(comment, view)

  return comment
}

const anchorLabel = (anchor?: Anchor): ReadonlyArray<string> =>
  anchor === undefined
    ? []
    : {
        current: [],
        outdated: [vscode.l10n.t("Outdated")],
        deleted: [vscode.l10n.t("Outdated (file deleted)")]
      }[anchor.kind]

const anchorContext = (finding: Finding, anchor?: Anchor): ReadonlyArray<string> => [
  ...(anchor === undefined || anchor.kind === "deleted" ? [] : ["inWorkspace"]),
  ...(finding.fix !== undefined && anchor?.kind === "current" ? ["fixable"] : [])
]

const isEditing = (comment: vscode.Comment): boolean => comment.mode === vscode.CommentMode.Editing

const sentComments = new WeakMap<vscode.CommentThread, string>()

const commentsKey = (run: ReviewRun, placed: PlacedFinding): string =>
  JSON.stringify([
    run.tool.name,
    run.endTime,
    placed.finding.message,
    placed.finding.region,
    placed.finding.fix,
    stateOf(placed.finding),
    placed.finding.replies
  ])

const commentsOf = (run: ReviewRun, placed: PlacedFinding, shown: ReadonlyArray<vscode.Comment>): Array<vscode.Comment> => {
  const comments = new Map(shown.map((comment) => [replyOf(comment)?.id, comment]))
  const editing = shown.some((comment) => isEditing(comment))

  return [
    findingComment(run, placed),
    ...placed.finding.replies.map((reply) => {
      const comment = comments.get(reply.id)

      return comment !== undefined && isEditing(comment) ? comment : replyComment(reply, historyViewOf(comment), !editing && isMine(reply))
    })
  ]
}

const criterionContext = (run: ReviewRun, finding: Finding): ReadonlyArray<string> =>
  criterionOf(run, finding.ruleId) === undefined ? [] : ["criterion"]

const numberLabel = ({ number, total }: NumberedFinding): ReadonlyArray<string> =>
  total === 1 ? [] : [vscode.l10n.t("{0} of {1}", number, total)]

const numberContext = ({ total }: NumberedFinding): ReadonlyArray<string> => (total === 1 ? [] : ["several"])

const describeThread = (thread: vscode.CommentThread, run: ReviewRun, numbered: NumberedFinding, anchor?: Anchor): void => {
  const { finding, rule } = numbered.placed
  const state = stateOf(finding)
  const label = [...numberLabel(numbered), ...(rule === undefined ? [] : [rule]), ...anchorLabel(anchor)].join(" · ")
  const contextValue = [state, ...numberContext(numbered), ...anchorContext(finding, anchor), ...criterionContext(run, finding)].join(" ")
  const resolved = state === "open" ? vscode.CommentThreadState.Unresolved : vscode.CommentThreadState.Resolved

  if (thread.label !== label) thread.label = label

  if (thread.contextValue !== contextValue) thread.contextValue = contextValue

  if (thread.state !== resolved) thread.state = resolved
}

const sendComments = (thread: vscode.CommentThread, comments: ReadonlyArray<vscode.Comment>): void => {
  thread.comments = comments
  thread.canReply = !comments.some((comment) => isEditing(comment))
}

const replaceComments = (thread: vscode.CommentThread, run: ReviewRun, placed: PlacedFinding): void => {
  sendComments(thread, commentsOf(run, placed, thread.comments))
  sentComments.set(thread, commentsKey(run, placed))
}

export const showHistory = (thread: vscode.CommentThread, id: string, view: HistoryView): void => {
  const comment = thread.comments.find((candidate) => !isEditing(candidate) && replyOf(candidate)?.id === id)
  const reply = comment === undefined ? undefined : replyOf(comment)

  if (comment === undefined || reply === undefined) return

  comment.body = replyBody(reply, view)
  historyViews.set(comment, view)
  thread.comments = [...thread.comments]
}

export const startEditing = (thread: vscode.CommentThread, comment: vscode.Comment, reply: Reply): void => {
  comment.body = replyText(reply)
  comment.mode = vscode.CommentMode.Editing
  historyViews.set(comment, { open: historyViewOf(comment).open })

  for (const shown of thread.comments) delete shown.contextValue

  sendComments(thread, [...thread.comments])
}

export const reopenEditor = (thread: vscode.CommentThread, comment: vscode.Comment, reply: Reply): void => {
  const reopened = { ...comment }
  commentedReplies.set(reopened, reply)
  historyViews.set(reopened, historyViewOf(comment))
  sendComments(
    thread,
    thread.comments.map((shown) => (shown === comment ? reopened : shown))
  )
}

export const stopEditing = (thread: vscode.CommentThread, comment: vscode.Comment, run: ReviewRun, placed: PlacedFinding): void => {
  comment.mode = vscode.CommentMode.Preview
  replaceComments(thread, run, placed)
}

export const updateThread = (thread: vscode.CommentThread, run: ReviewRun, numbered: NumberedFinding, anchor?: Anchor): void => {
  const { placed } = numbered
  const nextRange = toRange(placed.range)

  if (thread.range === undefined || !thread.range.isEqual(nextRange)) {
    thread.range = nextRange
  }

  if (sentComments.get(thread) !== commentsKey(run, placed)) replaceComments(thread, run, placed)

  describeThread(thread, run, numbered, anchor)
}

export const createThread = (
  controller: vscode.CommentController,
  uri: vscode.Uri,
  run: ReviewRun,
  numbered: NumberedFinding,
  anchor?: Anchor
): vscode.CommentThread => {
  const { placed } = numbered
  const thread = controller.createCommentThread(uri, toRange(placed.range), commentsOf(run, placed, []))

  sentComments.set(thread, commentsKey(run, placed))
  thread.collapsibleState =
    stateOf(placed.finding) === "open" ? vscode.CommentThreadCollapsibleState.Expanded : vscode.CommentThreadCollapsibleState.Collapsed
  describeThread(thread, run, numbered, anchor)

  return thread
}

export type Move = "previous" | "next"

const FOCUS_SCROLLS_WITHIN = "130 millis"

export const moveFrom = Effect.fn("moveFrom")(function* ({ uri, range }: vscode.CommentThread, move: Move) {
  const editor = [vscode.window.activeTextEditor, ...vscode.window.visibleTextEditors].find(
    (candidate) => candidate?.document.uri.toString() === uri.toString()
  )

  if (editor === undefined || range === undefined) return

  const reveal = Effect.promise(async () => {
    editor.selection = new vscode.Selection(range.start, range.start)
    await vscode.commands.executeCommand(`editor.action.${move}CommentThreadAction`)
  })

  yield* reveal
  const { selection } = editor
  yield* Effect.sleep(FOCUS_SCROLLS_WITHIN)

  if (editor.selection.isEqual(selection)) yield* reveal
})
