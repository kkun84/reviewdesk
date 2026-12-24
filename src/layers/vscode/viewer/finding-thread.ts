import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import { fixDiff } from "../../../core/fix.ts"
import { isWrittenBy, replyState, replyText, type FindingState, type Reply } from "../../../core/finding-response.ts"
import { localTimeLabel } from "../../../core/local-time.ts"
import { criterionOf, lineSpan, stateOf, type Finding, type Level, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, type NumberedFinding, type PlacedFinding, type TextRange } from "../../../core/run-view.ts"
import { personAuthor } from "../author.ts"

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

const plainText = (text: string): string => new vscode.MarkdownString().appendText(text).value.replaceAll("<", "&lt;")

export const SHOW_HISTORY_COMMAND = "reviewdesk.showReplyHistory"

export type HistoryView = "list" | number

const historyLink = (label: string, id: string, view?: HistoryView): string =>
  `[${label}](command:${SHOW_HISTORY_COMMAND}?${encodeURIComponent(JSON.stringify([{ id, view }]))})`

const versionLabel = (name: string, time: string, at: number, last: number): string => {
  if (at === 0) return vscode.l10n.t("{0} posted on {1}", name, time)

  return at === last ? vscode.l10n.t("{0} edited on {1} (most recent)", name, time) : vscode.l10n.t("{0} edited on {1}", name, time)
}

const historyList = (id: string, labels: ReadonlyArray<string>): string =>
  labels
    .map((label, at) => `- ${historyLink(label, id, at)}`)
    .toReversed()
    .join("\n")

const historyLines = ({ id, author, versions = [] }: Reply, view: HistoryView): ReadonlyArray<string> => {
  const close = historyLink(vscode.l10n.t("Close"), id)

  const labels = versions.map(({ time }, at) =>
    versionLabel(plainText(author.name), localTimeLabel(new Date(time)), at, versions.length - 1)
  )

  return view === "list"
    ? [`${vscode.l10n.t("Edited")} · ${close}`, historyList(id, labels), "---"]
    : [`${historyLink(vscode.l10n.t("Back"), id, "list")} · ${close}\\\n${labels[view]}`]
}

const replyBody = (reply: Reply, view?: HistoryView): vscode.MarkdownString => {
  const latest = replyText(reply)

  if (reply.versions === undefined) return new vscode.MarkdownString(plainText(latest))

  const lines = view === undefined ? [historyLink(vscode.l10n.t("Edited"), reply.id, "list")] : historyLines(reply, view)
  const shown = view === undefined || view === "list" ? latest : (reply.versions[view]?.text ?? latest)
  const body = new vscode.MarkdownString([...lines, plainText(shown)].join("\n\n"))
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

const replyComment = (reply: Reply): vscode.Comment => {
  const comment: vscode.Comment = {
    author: { name: reply.author.name },
    body: replyBody(reply),
    mode: vscode.CommentMode.Preview,
    ...(isWrittenBy(reply, personAuthor()) ? { contextValue: EDITABLE } : {}),
    label: replyLabels(reply).join(" · "),
    timestamp: new Date(reply.time)
  }

  commentedReplies.set(comment, reply)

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

const commentsOf = (run: ReviewRun, placed: PlacedFinding): Array<vscode.Comment> => [
  findingComment(run, placed),
  ...placed.finding.replies.map((reply) => replyComment(reply))
]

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

const isEditing = (comment: vscode.Comment): boolean => comment.mode === vscode.CommentMode.Editing

const replaceComments = (thread: vscode.CommentThread, run: ReviewRun, placed: PlacedFinding): void => {
  const editing = new Map(thread.comments.filter((comment) => isEditing(comment)).map((comment) => [replyOf(comment)?.id, comment]))

  thread.comments = commentsOf(run, placed).map((comment) => editing.get(replyOf(comment)?.id) ?? comment)
  sentComments.set(thread, commentsKey(run, placed))
}

export const showHistory = (thread: vscode.CommentThread, id: string, view?: HistoryView): void => {
  const comment = thread.comments.find((candidate) => !isEditing(candidate) && replyOf(candidate)?.id === id)
  const reply = comment === undefined ? undefined : replyOf(comment)

  if (comment === undefined || reply === undefined) return

  comment.body = replyBody(reply, view)
  thread.comments = [...thread.comments]
}

export const startEditing = (thread: vscode.CommentThread, comment: vscode.Comment, reply: Reply): void => {
  comment.body = replyText(reply)
  comment.mode = vscode.CommentMode.Editing
  delete comment.contextValue
  thread.comments = [...thread.comments]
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
  const thread = controller.createCommentThread(uri, toRange(placed.range), commentsOf(run, placed))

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
