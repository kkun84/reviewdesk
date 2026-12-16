import type { DiffStatus } from "../../../../core/review-run.ts"
import type { GithubTab } from "./state.ts"

export interface GithubTexts {
  readonly tabs: Readonly<Record<GithubTab, string>>
  readonly tabList: string
  readonly badge: { readonly open: string; readonly done: string }
  readonly meta: (tool: string, findings: number, files: number) => string
  readonly description: string
  readonly toggleTree: string
  readonly fileTree: string
  readonly filter: string
  readonly viewedProgress: (viewed: number, total: number) => string
  readonly viewed: string
  readonly toggleFile: (path: string) => string
  readonly expandUp: string
  readonly expandDown: string
  readonly expandAll: string
  readonly hidden: (lines: number) => string
  readonly resolvedBy: (name: string) => string
  readonly showResolved: string
  readonly replyPrompt: string
  readonly cancel: string
  readonly comment: string
  readonly resolve: string
  readonly unresolve: string
  readonly bot: string
  readonly commentOn: (start: number, end: number) => string
  readonly status: Readonly<Record<DiffStatus, string>>
  readonly checksHeading: (count: number) => string
  readonly checkDone: string
  readonly checkUnfinished: string
  readonly threadsHeading: (count: number) => string
  readonly noMatch: string
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

export const GITHUB_TEXTS: Readonly<Record<"ja" | "en", GithubTexts>> = {
  ja: {
    tabs: { conversation: "会話", checks: "チェック", files: "変更されたファイル" },
    tabList: "レビューの表示",
    badge: { open: "オープン", done: "対応済み" },
    meta: (tool, findings, files) => `${tool}が${files}ファイルに${findings}件の指摘を付けました`,
    description: "レビューの説明",
    toggleTree: "ファイルツリー",
    fileTree: "ファイルツリー",
    filter: "変更されたファイルを絞り込む",
    viewedProgress: (viewed, total) => `${viewed} / ${total} ファイルを確認済み`,
    viewed: "確認済み",
    toggleFile: (path) => `${path}の差分`,
    expandUp: "上に広げる",
    expandDown: "下に広げる",
    expandAll: "全部広げる",
    hidden: (lines) => `${lines}行を隠しています`,
    resolvedBy: (name) => `${name}がこの会話を解決済みにしました。`,
    showResolved: "解決済みの会話を見る",
    replyPrompt: "返信を書く…",
    cancel: "キャンセル",
    comment: "コメント",
    resolve: "会話を解決",
    unresolve: "会話の解決を取り消す",
    bot: "ボット",
    commentOn: (start, end) => (start === end ? `${start}行目へのコメント` : `${start}〜${end}行目へのコメント`),
    status: { added: "追加", deleted: "削除", modified: "変更", renamed: "名前の変更", copied: "コピー" },
    checksHeading: (count) => `観点(${count}件)`,
    checkDone: "完了",
    checkUnfinished: "未完了",
    threadsHeading: (count) => `指摘の会話(${count}件)`,
    noMatch: "絞り込みに合うファイルはありません。"
  },
  en: {
    tabs: { conversation: "Conversation", checks: "Checks", files: "Files changed" },
    tabList: "Review views",
    badge: { open: "Open", done: "Addressed" },
    meta: (tool, findings, files) => `${tool} left ${plural(findings, "finding", "findings")} on ${plural(files, "file", "files")}`,
    description: "Review description",
    toggleTree: "File tree",
    fileTree: "File tree",
    filter: "Filter changed files",
    viewedProgress: (viewed, total) => `${viewed} / ${total} files viewed`,
    viewed: "Viewed",
    toggleFile: (path) => `Diff of ${path}`,
    expandUp: "Expand Up",
    expandDown: "Expand Down",
    expandAll: "Expand All",
    hidden: (lines) => `${plural(lines, "line", "lines")} hidden`,
    resolvedBy: (name) => `${name} marked this conversation as resolved.`,
    showResolved: "Show resolved conversation",
    replyPrompt: "Reply…",
    cancel: "Cancel",
    comment: "Comment",
    resolve: "Resolve conversation",
    unresolve: "Unresolve conversation",
    bot: "bot",
    commentOn: (start, end) => (start === end ? `Comment on line ${start}` : `Comment on lines ${start} to ${end}`),
    status: { added: "added", deleted: "deleted", modified: "modified", renamed: "renamed", copied: "copied" },
    checksHeading: (count) => `Criteria (${count})`,
    checkDone: "Completed",
    checkUnfinished: "Not finished",
    threadsHeading: (count) => `Finding conversations (${count})`,
    noMatch: "No files match the filter."
  }
}
