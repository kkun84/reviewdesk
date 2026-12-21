import { Schema } from "effect"
import type { FindingState, ResponseActionKind } from "../../../core/finding-response.ts"
import type { Level, ReviewKind } from "../../../core/review-run.ts"

export const Language = Schema.Literals(["ja", "en"])

type Count = (count: number) => string

type Column = "line" | "before" | "after" | "change" | "code"

type Named = (name: string) => string

interface FileProblemTexts {
  readonly Several: Count
  readonly TooLarge: Named
  readonly Unreadable: Named
  readonly NotUtf8: Named
  readonly Invalid: Named
  readonly NotImported: Named
}

export interface Texts {
  readonly title: string
  readonly pageTitle: (subject: string) => string
  readonly intro: string
  readonly howToCopy: string
  readonly pasteClipboard: string
  readonly chooseFile: string
  readonly problem: FileProblemTexts
  readonly clipboardFailed: string
  readonly pasteLabel: string
  readonly showPasted: string
  readonly invalid: string
  readonly copy: string
  readonly download: string
  readonly downloaded: Named
  readonly importReplies: string
  readonly imported: (name: string, added: number) => string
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
  readonly action: Readonly<Record<ResponseActionKind, string>>
  readonly state: Readonly<Record<FindingState, string>>
  readonly change: Readonly<Record<FindingState, string>>
  readonly agent: string
  readonly notSaved: string
  readonly respondFailed: string
  readonly openAnother: string
  readonly discardQuestion: (name: string) => string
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
  readonly lines: (start: number, end: number) => string
  readonly jump: string
  readonly code: string
  readonly column: Readonly<Record<Column, string>>
  readonly fix: string
  readonly fixDescription: (description: string) => string
  readonly copyFix: string
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

export const TEXTS: Readonly<Record<typeof Language.Type, Texts>> = {
  ja: {
    title: "Reviewdeskビューア",
    pageTitle: (subject) => `${subject} - Reviewdesk`,
    intro:
      "結果ファイル(.review-history/<実行ID>.reviewdesk.sarif)を選ぶか、このページにドロップして開きます。内容を貼り付けて開くこともできます。",
    howToCopy: "VS Codeでは、「レビュー履歴」の実行を右クリックして「レビュー結果をコピー」を選ぶと、内容をコピーできます。",
    pasteClipboard: "クリップボードから開く",
    chooseFile: "結果ファイルを開く",
    problem: {
      Several: (count) => `複数のファイル(${count}件)は同時に開けません。結果ファイルは1つずつ開いてください。`,
      TooLarge: (name) => `「${name}」はサイズ上限(32MiB)を超えているため開けません。`,
      Unreadable: (name) => `「${name}」を読み込めませんでした。`,
      NotUtf8: (name) => `「${name}」はUTF-8のテキストとして読み込めませんでした。`,
      Invalid: (name) => `「${name}」はReviewdeskの結果ファイルとして読み込めません: `,
      NotImported: (name) => `「${name}」から返信を取り込めませんでした: `
    },
    clipboardFailed: "クリップボードを読み込めませんでした。下の欄に貼り付けてください。",
    pasteLabel: "または、レビュー結果を貼り付ける",
    showPasted: "開く",
    invalid: "Reviewdeskの結果ファイルとして読み込めません: ",
    copy: "レビュー結果をコピー",
    download: "レビュー結果をダウンロード",
    downloaded: (name) => `「${name}」のダウンロードを開始しました。`,
    importReplies: "ファイルから返信を取り込む",
    imported: (name, added) =>
      added === 0 ? `「${name}」には取り込む新しい返信がありませんでした。` : `「${name}」から返信を${added}件取り込みました。`,
    copyTable: "表をコピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。下の欄の内容を選択してコピーしてください。",
    resultText: "レビュー結果の内容",
    tableText: "表の内容",
    fixText: "修正後のコード",
    author: "返信者名",
    needAuthor: "返信するには返信者名を入力してください。",
    enterAuthor: "入力欄へ移動",
    replyText: "返信",
    reasonHint: "「予定なしとしてクローズ」する場合は理由を入力してください。",
    action: { comment: "返信", complete: "完了としてクローズ", dismiss: "予定なしとしてクローズ", reopen: "再オープン" },
    state: { open: "オープン", completed: "クローズ(完了)", not_planned: "クローズ(予定なし)" },
    change: { open: "再オープン", completed: "完了としてクローズ", not_planned: "予定なしとしてクローズ" },
    agent: "エージェント",
    notSaved: "未保存の返信があります。ページを閉じる前に、レビュー結果をダウンロードするかコピーして保存してください。",
    respondFailed: "返信を書き込めませんでした: ",
    openAnother: "別のレビュー結果を開く",
    discardQuestion: (name) => `未保存の返信や入力中の内容は失われます。「${name}」を開きますか?`,
    discard: "破棄して開く",
    keep: "このまま続ける",
    overview: "レビューの概要",
    needAction: (count) => `要対応の指摘${count}件`,
    counts: (findings, files) => `計${findings}件 / ${files}ファイル`,
    levels: (counts) => `エラー${counts.error}件、警告${counts.warning}件、情報${counts.note}件`,
    kind: { paths: "ファイルレビュー", diff: "差分レビュー" },
    started: "開始:",
    stopped: "このレビューは途中で中断されました。未完了の観点の指摘は含まれていません。",
    criteria: (count) => `観点(${count}件)`,
    criterionFindings: (count) => `${count}件`,
    notFinished: "未完了",
    files: "指摘があるファイル",
    addressed: "対応済み",
    noFindings: "指摘はありません。",
    level: { error: "エラー", warning: "警告", note: "情報" },
    lines: (start, end) => (start === end ? `${start}行目` : `${start}〜${end}行目`),
    jump: "このファイルの指摘",
    code: "レビュー時点のコード",
    column: { line: "行", before: "変更前の行", after: "変更後の行", change: "変更(+は追加、-は削除)", code: "コード" },
    fix: "修正案",
    fixDescription: (description) => `修正案: ${description}`,
    copyFix: "修正後のコードをコピー"
  },
  en: {
    title: "Reviewdesk Viewer",
    pageTitle: (subject) => `${subject} - Reviewdesk`,
    intro:
      "Choose a result file (.review-history/<run ID>.reviewdesk.sarif) or drop it on this page to open it. You can also paste its contents.",
    howToCopy: 'In VS Code, right-click a run in "Review History" and choose "Copy Review Result" to copy the contents.',
    pasteClipboard: "Open from Clipboard",
    chooseFile: "Open Result File",
    problem: {
      Several: (count) => `Cannot open ${count} files at once. Open one result file at a time.`,
      TooLarge: (name) => `${name} exceeds the 32 MiB limit and cannot be opened.`,
      Unreadable: (name) => `Could not read ${name}.`,
      NotUtf8: (name) => `${name} is not UTF-8 text.`,
      Invalid: (name) => `${name} is not a valid Reviewdesk result file: `,
      NotImported: (name) => `Could not import replies from ${name}: `
    },
    clipboardFailed: "Could not read the clipboard. Paste into the box below.",
    pasteLabel: "Or paste a review result",
    showPasted: "Open",
    invalid: "This is not a valid Reviewdesk result file: ",
    copy: "Copy Review Result",
    download: "Download Review Result",
    downloaded: (name) => `Started downloading ${name}.`,
    importReplies: "Import Replies from File",
    imported: (name, added) =>
      added === 0 ? `${name} has no new replies to import.` : `Imported ${plural(added, "reply", "replies")} from ${name}.`,
    copyTable: "Copy Table",
    copied: "Copied.",
    copyFailed: "Could not copy. Select the text below and copy it.",
    resultText: "Review result contents",
    tableText: "Table contents",
    fixText: "Suggested code",
    author: "Reply as",
    needAuthor: "Enter your name to reply.",
    enterAuthor: "Go to name field",
    replyText: "Reply",
    reasonHint: 'To "Close as Not Planned", write the reason.',
    action: { comment: "Reply", complete: "Close as Completed", dismiss: "Close as Not Planned", reopen: "Reopen" },
    state: { open: "Open", completed: "Closed as completed", not_planned: "Closed as not planned" },
    change: { open: "Reopened", completed: "Closed as completed", not_planned: "Closed as not planned" },
    agent: "Agent",
    notSaved: "You have unsaved replies. Download or copy the review result before leaving this page.",
    respondFailed: "Could not add the reply: ",
    openAnother: "Open Another Review Result",
    discardQuestion: (name) => `Unsaved replies and drafts will be lost. Open ${name}?`,
    discard: "Discard and Open",
    keep: "Keep Reviewing",
    overview: "Review overview",
    needAction: (count) => (count === 1 ? "1 finding needs action" : `${count} findings need action`),
    counts: (findings, files) => `${plural(findings, "finding", "findings")} in ${plural(files, "file", "files")}`,
    levels: (counts) =>
      [plural(counts.error, "error", "errors"), plural(counts.warning, "warning", "warnings"), plural(counts.note, "note", "notes")].join(
        ", "
      ),
    kind: { paths: "File review", diff: "Diff review" },
    started: "Started:",
    stopped: "This review stopped before it finished. Findings of unfinished criteria are missing.",
    criteria: (count) => `Criteria (${count})`,
    criterionFindings: (count) => plural(count, "finding", "findings"),
    notFinished: "Not finished",
    files: "Files with findings",
    addressed: "Addressed",
    noFindings: "No findings.",
    level: { error: "Error", warning: "Warning", note: "Note" },
    lines: (start, end) => (start === end ? `Line ${start}` : `Lines ${start}-${end}`),
    jump: "Findings in this file",
    code: "Code at review time",
    column: { line: "Line", before: "Line before", after: "Line after", change: "Change (+ added, - removed)", code: "Code" },
    fix: "Suggested change",
    fixDescription: (description) => `Suggested change: ${description}`,
    copyFix: "Copy Suggested Code"
  }
}
