import { Schema } from "effect"
import type { FindingState, Level, ReviewKind } from "../../../core/review-run.ts"
import type { ResponseAction } from "./discussion.ts"

export const Language = Schema.Literals(["ja", "en"])

export interface Texts {
  readonly title: string
  readonly intro: string
  readonly pasteLabel: string
  readonly showPasted: string
  readonly invalid: (reason: string) => string
  readonly copy: string
  readonly copyTable: string
  readonly copied: string
  readonly copyFailed: string
  readonly resultText: string
  readonly tableText: string
  readonly author: string
  readonly needAuthor: string
  readonly replyText: string
  readonly replyPlaceholder: string
  readonly action: Readonly<Record<ResponseAction, string>>
  readonly state: Readonly<Record<FindingState, string>>
  readonly change: Readonly<Record<FindingState, string>>
  readonly agent: string
  readonly open: (count: number) => string
  readonly notSaved: string
  readonly respondFailed: (reason: string) => string
  readonly openAnother: string
  readonly kind: Readonly<Record<ReviewKind, string>>
  readonly counts: (findings: number, files: number) => string
  readonly stopped: string
  readonly criteria: string
  readonly notFinished: string
  readonly files: string
  readonly noFindings: string
  readonly chooseFromList: string
  readonly level: Readonly<Record<Level, string>>
  readonly outOfRange: (line: number) => string
  readonly line: string
  readonly fix: string
  readonly fixDescription: (description: string) => string
  readonly copyFix: string
  readonly fixText: string
}

export const TEXTS: Readonly<Record<typeof Language.Type, Texts>> = {
  ja: {
    title: "swarm-reviewの結果",
    intro: "結果ファイル(.review-history/<実行ID>.swarm-review.sarif)の中身を貼り付けてください。",
    pasteLabel: "レビュー結果を貼り付ける",
    showPasted: "表示する",
    invalid: (reason) => `swarm-reviewの結果として読めません: ${reason}`,
    copy: "レビュー結果をコピー",
    copyTable: "表をコピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。下の欄の中身を選んでコピーしてください。",
    resultText: "レビュー結果の中身",
    tableText: "表の中身",
    author: "あなたの名前",
    needAuthor: "返信するには、上の欄に名前を入れてください。",
    replyText: "返信",
    replyPlaceholder: "返信を書きます。予定なしとしてクローズする時は理由を書きます。",
    action: { reply: "返信", completed: "完了としてクローズ", not_planned: "予定なしとしてクローズ", open: "再オープン" },
    state: { open: "オープン", completed: "クローズ(完了)", not_planned: "クローズ(予定なし)" },
    change: { open: "再オープンした", completed: "完了としてクローズした", not_planned: "予定なしとしてクローズした" },
    agent: "エージェント",
    open: (count) => `対応が要る指摘 ${count}件`,
    notSaved: "返信はこのページの中だけにあります。レビュー結果をコピーして持ち帰ってください。",
    respondFailed: (reason) => `返信を書き込めませんでした: ${reason}`,
    openAnother: "別のレビュー結果を貼り付ける",
    kind: { paths: "ファイル", diff: "差分" },
    counts: (findings, files) => `${findings}件 / ${files}ファイル`,
    stopped: "中断",
    criteria: "観点",
    notFinished: "(未完了)",
    files: "指摘の付いたファイル",
    noFindings: "指摘はありません。",
    chooseFromList: "ファイルを選ぶと、レビュー時点のコードと指摘が出ます。",
    level: { error: "エラー", warning: "警告", note: "情報" },
    outOfRange: (line) => `(記録された位置がこのファイルの外です: ${line}行目)`,
    line: "行",
    fix: "修正案",
    fixDescription: (description) => `修正案: ${description}`,
    copyFix: "修正案の行をコピー",
    fixText: "修正案の行"
  },
  en: {
    title: "swarm-review results",
    intro: "Paste the contents of a result file (.review-history/<run ID>.swarm-review.sarif).",
    pasteLabel: "Paste Review Result",
    showPasted: "Show",
    invalid: (reason) => `This is not a swarm-review result: ${reason}`,
    copy: "Copy Review Result",
    copyTable: "Copy Table",
    copied: "Copied.",
    copyFailed: "Could not copy. Select the contents of the box below and copy them.",
    resultText: "Review result contents",
    tableText: "Table contents",
    author: "Your name",
    needAuthor: "Enter your name in the box above to reply.",
    replyText: "Reply",
    replyPlaceholder: "Write a reply. To close as not planned, write the reason.",
    action: { reply: "Reply", completed: "Close as completed", not_planned: "Close as not planned", open: "Reopen" },
    state: { open: "Open", completed: "Closed as completed", not_planned: "Closed as not planned" },
    change: { open: "Reopened", completed: "Closed as completed", not_planned: "Closed as not planned" },
    agent: "Agent",
    open: (count) => `${count} findings need action`,
    notSaved: "Replies live only in this page. Copy the review result to take them back.",
    respondFailed: (reason) => `Could not add the reply: ${reason}`,
    openAnother: "Paste Another Review Result",
    kind: { paths: "Files", diff: "Diff" },
    counts: (findings, files) => `${findings} findings / ${files} files`,
    stopped: "Stopped",
    criteria: "Criteria",
    notFinished: "(not finished)",
    files: "Files with findings",
    noFindings: "No findings.",
    chooseFromList: "Choose a file to see the code at review time and its findings.",
    level: { error: "Error", warning: "Warning", note: "Note" },
    outOfRange: (line) => `(The recorded position is outside this file: line ${line})`,
    line: "Line",
    fix: "Suggested change",
    fixDescription: (description) => `Suggested change: ${description}`,
    copyFix: "Copy Suggested Lines",
    fixText: "Suggested lines"
  }
}
