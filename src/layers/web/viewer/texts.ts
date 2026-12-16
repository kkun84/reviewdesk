import { Schema } from "effect"
import type { FindingState, Level, ReviewKind } from "../../../core/review-run.ts"
import type { ResponseAction } from "./discussion.ts"
import { GITHUB_TEXTS, type GithubTexts } from "./github/texts.ts"
import type { SkinLabels } from "./skin.ts"
import { VSCODE_TEXTS, type VscodeTexts } from "./vscode/texts.ts"

export const Language = Schema.Literals(["ja", "en"])

type Count = (count: number) => string

type Column = "line" | "before" | "after" | "change" | "code"

export interface Texts {
  readonly title: string
  readonly pageTitle: (subject: string) => string
  readonly intro: string
  readonly howToCopy: string
  readonly pasteClipboard: string
  readonly clipboardFailed: string
  readonly pasteLabel: string
  readonly showPasted: string
  readonly invalid: string
  readonly copy: string
  readonly copyTable: string
  readonly copied: string
  readonly copyFailed: string
  readonly resultText: string
  readonly tableText: string
  readonly fixText: string
  readonly author: string
  readonly needAuthor: string
  readonly enterAuthor: string
  readonly replyText: string
  readonly reasonHint: string
  readonly action: Readonly<Record<ResponseAction, string>>
  readonly state: Readonly<Record<FindingState, string>>
  readonly change: Readonly<Record<FindingState, string>>
  readonly agent: string
  readonly notSaved: string
  readonly respondFailed: string
  readonly openAnother: string
  readonly discardQuestion: string
  readonly discard: string
  readonly keep: string
  readonly overview: string
  readonly needAction: Count
  readonly counts: (findings: number, files: number) => string
  readonly levels: (counts: Readonly<Record<Level, number>>) => string
  readonly kind: Readonly<Record<ReviewKind, string>>
  readonly started: string
  readonly stopped: string
  readonly criteria: Count
  readonly criterionFindings: Count
  readonly notFinished: string
  readonly files: string
  readonly addressed: string
  readonly noFindings: string
  readonly level: Readonly<Record<Level, string>>
  readonly outOfRange: (line: number) => string
  readonly lines: (start: number, end: number) => string
  readonly jump: string
  readonly code: string
  readonly column: Readonly<Record<Column, string>>
  readonly fix: string
  readonly fixDescription: (description: string) => string
  readonly copyFix: string
  readonly closeNotice: string
  readonly language: "ja" | "en"
  readonly skin: SkinLabels
  readonly github: GithubTexts
  readonly vscode: VscodeTexts
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

export const TEXTS: Readonly<Record<typeof Language.Type, Texts>> = {
  ja: {
    title: "swarm-reviewの結果",
    pageTitle: (subject) => `${subject} - swarm-review`,
    intro: "結果ファイル(.review-history/<実行ID>.swarm-review.sarif)の中身を貼り付けてください。",
    howToCopy: "VS Codeでは、「レビュー履歴」の実行を右クリックして「結果をコピー」を選ぶと、中身をコピーできます。",
    pasteClipboard: "クリップボードから読んで表示する",
    clipboardFailed: "クリップボードを読めませんでした。下の欄に貼り付けてください。",
    pasteLabel: "レビュー結果を貼り付ける",
    showPasted: "表示する",
    invalid: "swarm-reviewの結果として読めません: ",
    copy: "レビュー結果をコピー",
    copyTable: "表をコピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。下の欄の中身を選んでコピーしてください。",
    resultText: "レビュー結果の中身",
    tableText: "表の中身",
    fixText: "修正案の行",
    author: "あなたの名前",
    needAuthor: "返信するには、名前を入れてください。",
    enterAuthor: "名前を入れる",
    replyText: "返信",
    reasonHint: "「予定なしとしてクローズ」には、理由を書きます。",
    action: { reply: "返信", completed: "完了としてクローズ", not_planned: "予定なしとしてクローズ", open: "再オープン" },
    state: { open: "オープン", completed: "クローズ(完了)", not_planned: "クローズ(予定なし)" },
    change: { open: "再オープンした", completed: "完了としてクローズした", not_planned: "予定なしとしてクローズした" },
    agent: "エージェント",
    notSaved: "返信はこのページの中だけにあります。レビュー結果をコピーして持ち帰ってください。",
    respondFailed: "返信を書き込めませんでした: ",
    openAnother: "別のレビュー結果を貼り付ける",
    discardQuestion: "コピーしていない返信と書きかけの返信は消えます。別のレビュー結果を貼り付けますか?",
    discard: "消して貼り付ける",
    keep: "このまま続ける",
    overview: "レビューの概要",
    needAction: (count) => `対応が要る指摘${count}件`,
    counts: (findings, files) => `${findings}件 / ${files}ファイル`,
    levels: (counts) => `エラー${counts.error}件、警告${counts.warning}件、情報${counts.note}件`,
    kind: { paths: "ファイルのレビュー", diff: "差分のレビュー" },
    started: "開始",
    stopped: "このレビューは途中で止まりました。終えていない観点の指摘は入っていません。",
    criteria: (count) => `観点(${count}件)`,
    criterionFindings: (count) => `${count}件`,
    notFinished: "未完了",
    files: "指摘の付いたファイル",
    addressed: "対応済み",
    noFindings: "指摘はありません。",
    level: { error: "エラー", warning: "警告", note: "情報" },
    outOfRange: (line) => `(記録された位置がこのファイルの外です: ${line}行目)`,
    lines: (start, end) => (start === end ? `${start}行目` : `${start}〜${end}行目`),
    jump: "このファイルの指摘",
    code: "レビュー時点のコード",
    column: { line: "行", before: "変更前の行", after: "変更後の行", change: "変更(+は追加、-は削除)", code: "コード" },
    fix: "修正案",
    fixDescription: (description) => `修正案: ${description}`,
    copyFix: "修正案の行をコピー",
    closeNotice: "閉じる",
    language: "ja",
    skin: { legend: "表示", names: { swarm: "標準", github: "GitHub", vscode: "VS Code" } },
    github: GITHUB_TEXTS.ja,
    vscode: VSCODE_TEXTS.ja
  },
  en: {
    title: "swarm-review results",
    pageTitle: (subject) => `${subject} - swarm-review`,
    intro: "Paste the contents of a result file (.review-history/<run ID>.swarm-review.sarif).",
    howToCopy: 'In VS Code, right-click a run in "Review History" and choose "Copy Review Result" to copy the contents.',
    pasteClipboard: "Read from Clipboard and Show",
    clipboardFailed: "Could not read the clipboard. Paste into the box below.",
    pasteLabel: "Paste Review Result",
    showPasted: "Show",
    invalid: "This is not a swarm-review result: ",
    copy: "Copy Review Result",
    copyTable: "Copy Table",
    copied: "Copied.",
    copyFailed: "Could not copy. Select the contents of the box below and copy them.",
    resultText: "Review result contents",
    tableText: "Table contents",
    fixText: "Suggested lines",
    author: "Your name",
    needAuthor: "Enter your name to reply.",
    enterAuthor: "Enter Name",
    replyText: "Reply",
    reasonHint: 'To "Close as Not Planned", write the reason.',
    action: { reply: "Reply", completed: "Close as Completed", not_planned: "Close as Not Planned", open: "Reopen" },
    state: { open: "Open", completed: "Closed as completed", not_planned: "Closed as not planned" },
    change: { open: "Reopened", completed: "Closed as completed", not_planned: "Closed as not planned" },
    agent: "Agent",
    notSaved: "Replies live only in this page. Copy the review result to take them back.",
    respondFailed: "Could not add the reply: ",
    openAnother: "Paste Another Review Result",
    discardQuestion: "Replies you have not copied and unfinished replies will be lost. Paste another review result?",
    discard: "Discard and Paste",
    keep: "Keep Reviewing",
    overview: "Review overview",
    needAction: (count) => (count === 1 ? "1 finding needs action" : `${count} findings need action`),
    counts: (findings, files) => `${plural(findings, "finding", "findings")} in ${plural(files, "file", "files")}`,
    levels: (counts) =>
      [plural(counts.error, "error", "errors"), plural(counts.warning, "warning", "warnings"), plural(counts.note, "note", "notes")].join(
        ", "
      ),
    kind: { paths: "File review", diff: "Diff review" },
    started: "Started",
    stopped: "This review stopped before it finished. Findings of unfinished criteria are missing.",
    criteria: (count) => `Criteria (${count})`,
    criterionFindings: (count) => plural(count, "finding", "findings"),
    notFinished: "Not finished",
    files: "Files with findings",
    addressed: "Addressed",
    noFindings: "No findings.",
    level: { error: "Error", warning: "Warning", note: "Note" },
    outOfRange: (line) => `(The recorded position is outside this file: line ${line})`,
    lines: (start, end) => (start === end ? `Line ${start}` : `Lines ${start}-${end}`),
    jump: "Findings in this file",
    code: "Code at review time",
    column: { line: "Line", before: "Line before", after: "Line after", change: "Change (+ added, - removed)", code: "Code" },
    fix: "Suggested change",
    fixDescription: (description) => `Suggested change: ${description}`,
    copyFix: "Copy Suggested Lines",
    closeNotice: "Close",
    language: "en",
    skin: { legend: "View", names: { swarm: "Standard", github: "GitHub", vscode: "VS Code" } },
    github: GITHUB_TEXTS.en,
    vscode: VSCODE_TEXTS.en
  }
}
