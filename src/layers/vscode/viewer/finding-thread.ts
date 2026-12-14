import * as vscode from "vscode"
import { stateOf, type Finding, type FindingState, type Reply, type ReviewRun } from "../../../core/review-run.ts"
import type { PlacedFinding, TextRange } from "../../../core/run-view.ts"

export interface FindingTarget {
  readonly folder: string
  readonly file: string
  readonly guid: string
}

export const toRange = (range: TextRange): vscode.Range =>
  new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter)

const levelLabel = (finding: Finding): string =>
  ({ error: vscode.l10n.t("Error"), warning: vscode.l10n.t("Warning"), note: vscode.l10n.t("Note") })[finding.level]

const stateLabel = (state: FindingState): string =>
  ({ open: vscode.l10n.t("Not Addressed"), fixed: vscode.l10n.t("Fixed"), dropped: vscode.l10n.t("Won't Fix") })[state]

const changeLabel = (state: FindingState): string =>
  ({ open: vscode.l10n.t("Reopened"), fixed: vscode.l10n.t("Marked as fixed"), dropped: vscode.l10n.t("Marked as won't fix") })[state]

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

export const updateThread = (thread: vscode.CommentThread, run: ReviewRun, placed: PlacedFinding): void => {
  const state = stateOf(placed.finding)

  thread.range = toRange(placed.range)
  thread.comments = [findingComment(run, placed), ...placed.finding.replies.map((reply) => replyComment(reply))]
  thread.label = placed.criterion
  thread.contextValue = state
  thread.state = state === "open" ? vscode.CommentThreadState.Unresolved : vscode.CommentThreadState.Resolved
}

export const createThread = (
  controller: vscode.CommentController,
  document: vscode.TextDocument,
  run: ReviewRun,
  placed: PlacedFinding
): vscode.CommentThread => {
  const thread = controller.createCommentThread(document.uri, toRange(placed.range), [])

  thread.canReply = true
  thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded
  updateThread(thread, run, placed)

  return thread
}
