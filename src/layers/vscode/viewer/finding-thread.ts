import * as vscode from "vscode"
import type { Anchor } from "../../../core/anchor.ts"
import { stateOf, type Finding, type FindingState, type Reply, type ReviewRun } from "../../../core/review-run.ts"
import type { PlacedFinding, TextRange } from "../../../core/run-view.ts"

export interface FindingTarget {
  readonly folder: string
  readonly file: string
  readonly guid: string
  readonly run: ReviewRun
}

export const toRange = (range: TextRange): vscode.Range =>
  new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter)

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

const findingComment = (run: ReviewRun, placed: PlacedFinding): vscode.Comment => {
  const { finding, outOfRange } = placed

  return {
    author: { name: run.tool.name },
    body: new vscode.MarkdownString().appendText(
      outOfRange
        ? `${vscode.l10n.t("(The recorded position is outside this file: line {0})", finding.region.startLine)}\n\n${finding.message}`
        : finding.message
    ),
    mode: vscode.CommentMode.Preview,
    label: `${levelLabel(finding)} · ${stateLabel(stateOf(finding))}`,
    timestamp: new Date(run.endTime)
  }
}

const replyComment = (reply: Reply): vscode.Comment => ({
  author: { name: reply.author.name },
  body: new vscode.MarkdownString().appendText(reply.text),
  mode: vscode.CommentMode.Preview,
  label: [
    ...(reply.author.kind === "agent" ? [vscode.l10n.t("Agent")] : []),
    ...(reply.state === undefined ? [] : [changeLabel(reply.state)])
  ].join(" · "),
  timestamp: new Date(reply.time)
})

const anchorLabel = (anchor?: Anchor): ReadonlyArray<string> =>
  anchor === undefined
    ? []
    : {
        current: [],
        outdated: [vscode.l10n.t("Outdated")],
        deleted: [vscode.l10n.t("Outdated (file deleted)")]
      }[anchor.kind]

const anchorContext = (anchor?: Anchor): ReadonlyArray<string> => (anchor === undefined || anchor.kind === "deleted" ? [] : ["inWorkspace"])

const sentComments = new WeakMap<vscode.CommentThread, string>()

const commentsKey = (run: ReviewRun, placed: PlacedFinding): string =>
  JSON.stringify([
    run.tool.name,
    run.endTime,
    placed.outOfRange,
    placed.finding.message,
    placed.finding.region,
    stateOf(placed.finding),
    placed.finding.replies
  ])

const commentsOf = (run: ReviewRun, placed: PlacedFinding): Array<vscode.Comment> => [
  findingComment(run, placed),
  ...placed.finding.replies.map((reply) => replyComment(reply))
]

const describeThread = (thread: vscode.CommentThread, placed: PlacedFinding, anchor?: Anchor): void => {
  const state = stateOf(placed.finding)
  const label = [placed.criterion, ...anchorLabel(anchor)].join(" · ")
  const contextValue = [state, ...anchorContext(anchor)].join(" ")
  const resolved = state === "open" ? vscode.CommentThreadState.Unresolved : vscode.CommentThreadState.Resolved

  if (thread.label !== label) thread.label = label

  if (thread.contextValue !== contextValue) thread.contextValue = contextValue

  if (thread.state !== resolved) thread.state = resolved
}

export const updateThread = (thread: vscode.CommentThread, run: ReviewRun, placed: PlacedFinding, anchor?: Anchor): void => {
  const key = commentsKey(run, placed)

  thread.range = toRange(placed.range)

  if (sentComments.get(thread) !== key) {
    thread.comments = commentsOf(run, placed)
    sentComments.set(thread, key)
  }

  describeThread(thread, placed, anchor)
}

export const createThread = (
  controller: vscode.CommentController,
  uri: vscode.Uri,
  run: ReviewRun,
  placed: PlacedFinding,
  anchor?: Anchor
): vscode.CommentThread => {
  const thread = controller.createCommentThread(uri, toRange(placed.range), commentsOf(run, placed))

  sentComments.set(thread, commentsKey(run, placed))
  thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded
  updateThread(thread, run, placed, anchor)

  return thread
}
