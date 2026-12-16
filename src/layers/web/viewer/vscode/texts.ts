import type { DiffStatus } from "../../../../core/review-run.ts"

type Count = (count: number) => string

export interface VscodeTexts {
  readonly toggleSideBar: string
  readonly togglePanel: string
  readonly layoutControls: string
  readonly sideBarTitle: string
  readonly history: string
  readonly viewActions: string
  readonly collapseAll: string
  readonly menu: string
  readonly editorGroup: string
  readonly openEditors: string
  readonly overviewTab: string
  readonly tabTitle: (name: string, time: string) => string
  readonly preview: string
  readonly readOnly: string
  readonly closeTab: string
  readonly breadcrumbs: string
  readonly editorActions: string
  readonly openOverview: string
  readonly toggleInline: string
  readonly glyph: (line: number) => string
  readonly thread: (comments: number, start: number, end: number, title: string) => string
  readonly collapse: string
  readonly openCriterion: string
  readonly replyPrompt: string
  readonly placeholder: string
  readonly moveHint: string
  readonly commentsTitle: string
  readonly filter: string
  readonly hidePanel: string
  readonly noComments: string
  readonly lineLabel: (start: number, end: number) => string
  readonly replies: Count
  readonly lastReplyFrom: (name: string) => string
  readonly notifications: string
  readonly clearNotification: string
  readonly copyResult: string
  readonly close: string
  readonly overview: {
    readonly kind: string
    readonly status: string
    readonly started: string
    readonly ended: string
    readonly duration: string
    readonly tool: string
    readonly finished: string
    readonly stopped: string
    readonly targets: string
    readonly states: string
    readonly before: string
    readonly after: string
    readonly findings: string
    readonly reviewed: string
    readonly reviewedCount: (files: number, withFindings: number, without: number) => string
    readonly file: string
    readonly change: string
    readonly noFindings: string
    readonly criteria: string
    readonly criterion: string
    readonly notFinished: string
    readonly seconds: (hours: number, minutes: number, seconds: number) => string
    readonly kinds: { readonly paths: string; readonly diff: string }
    readonly statuses: Readonly<Record<DiffStatus, string>>
    readonly name: string
    readonly revision: string
    readonly branch: string
    readonly repository: string
    readonly workingTree: string
  }
}

const plural = (count: number, one: string, many: string): string => `${count} ${count === 1 ? one : many}`

export const VSCODE_TEXTS: Readonly<Record<"ja" | "en", VscodeTexts>> = {
  ja: {
    toggleSideBar: "プライマリ サイド バーの切り替え (Ctrl+B)",
    togglePanel: "パネルの切り替え (Ctrl+J)",
    layoutControls: "タイトル操作",
    sideBarTitle: "Swarm Review: レビュー履歴",
    history: "レビュー履歴",
    viewActions: "Swarm Review: レビュー履歴 アクション",
    collapseAll: "すべて折りたたむ",
    menu: "コンテキスト メニュー",
    editorGroup: "エディター グループ",
    openEditors: "開いているエディター",
    overviewTab: "レビューの概要",
    tabTitle: (name, time) => `${name} (レビュー${time})`,
    preview: "プレビュー",
    readOnly: "読み取り専用",
    closeTab: "閉じる (Ctrl+F4)",
    breadcrumbs: "階層リンク",
    editorActions: "エディター操作",
    openOverview: "レビューの概要を開く",
    toggleInline: "インライン ビューの切り替え",
    glyph: (line) => `${line} 行目のコメント スレッド`,
    thread: (comments, start, end, title) =>
      `${start === end ? `${start} 行` : `${start} 行から ${end} 行`}のコメント スレッド (コメント ${comments} 件)。${title}`,
    collapse: "閉じる",
    openCriterion: "観点を開く",
    replyPrompt: "返信...",
    placeholder: "返信を書きます。予定なしとしてクローズする時は、理由を書きます。",
    moveHint:
      "見出しで矢印キーを押すとコメントを動かします。Shift キーを押しながらだと大きく動かし、Home キーで元の位置と大きさに戻します。",
    commentsTitle: "コメント",
    filter: "フィルター (例: text, author)",
    hidePanel: "パネルを非表示",
    noComments: "このワークスペースにコメントはまだありません。",
    lineLabel: (start, end) => (start === end ? `[行: ${start}]` : `[行: ${start}-${end}]`),
    replies: (count) => `${count} 件の返信`,
    lastReplyFrom: (name) => `${name} からの最後の返信`,
    notifications: "通知",
    clearNotification: "通知のクリア",
    copyResult: "結果をコピー",
    close: "閉じる",
    overview: {
      kind: "種類",
      status: "状態",
      started: "開始",
      ended: "終了",
      duration: "所要時間",
      tool: "ツール",
      finished: "完了",
      stopped: "中断",
      targets: "レビューした対象",
      states: "比べた状態",
      before: "変更前",
      after: "変更後",
      findings: "指摘",
      reviewed: "レビューしたファイル",
      reviewedCount: (files, withFindings, without) => `${files}ファイル(指摘あり${withFindings}、指摘なし${without})`,
      file: "ファイル",
      change: "変更",
      noFindings: "指摘なし",
      criteria: "観点",
      criterion: "観点",
      notFinished: "未完了",
      seconds: (hours, minutes, seconds) =>
        hours > 0 ? `${hours}時間${minutes}分${seconds}秒` : minutes > 0 ? `${minutes}分${seconds}秒` : `${seconds}秒`,
      kinds: { paths: "ファイル", diff: "差分" },
      statuses: { added: "追加", modified: "変更", renamed: "名前の変更", copied: "コピー", deleted: "削除" },
      name: "名前",
      revision: "リビジョン",
      branch: "ブランチ",
      repository: "リポジトリ",
      workingTree: "作業ツリー"
    }
  },
  en: {
    toggleSideBar: "Toggle Primary Side Bar (Ctrl+B)",
    togglePanel: "Toggle Panel (Ctrl+J)",
    layoutControls: "Title actions",
    sideBarTitle: "Swarm Review: Review History",
    history: "Review History",
    viewActions: "Swarm Review: Review History actions",
    collapseAll: "Collapse All",
    menu: "Context menu",
    editorGroup: "Editor Group",
    openEditors: "Open Editors",
    overviewTab: "Review Overview",
    tabTitle: (name, time) => `${name} (review ${time})`,
    preview: "Preview",
    readOnly: "Read-only",
    closeTab: "Close (Ctrl+F4)",
    breadcrumbs: "Breadcrumbs",
    editorActions: "Editor actions",
    openOverview: "Open Review Overview",
    toggleInline: "Toggle Inline View",
    glyph: (line) => `Comment thread on line ${line}`,
    thread: (comments, start, end, title) =>
      `Comment thread with ${plural(comments, "comment", "comments")} on ${start === end ? `line ${start}` : `lines ${start} through ${end}`}. ${title}`,
    collapse: "Close",
    openCriterion: "Open Criterion",
    replyPrompt: "Reply...",
    placeholder: "Write a reply. To close as not planned, write the reason.",
    moveHint:
      "Press the arrow keys on the title to move the comment, with Shift to move it further, and Home to restore its position and size.",
    commentsTitle: "Comments",
    filter: "Filter (e.g. text, author)",
    hidePanel: "Hide Panel",
    noComments: "No comments have been added to this workspace yet.",
    lineLabel: (start, end) => (start === end ? `[Ln ${start}]` : `[Ln ${start}-${end}]`),
    replies: (count) => plural(count, "reply", "replies"),
    lastReplyFrom: (name) => `Last reply from ${name}`,
    notifications: "Notifications",
    clearNotification: "Clear Notification",
    copyResult: "Copy Review Result",
    close: "Close",
    overview: {
      kind: "Kind",
      status: "Status",
      started: "Started",
      ended: "Ended",
      duration: "Duration",
      tool: "Tool",
      finished: "Finished",
      stopped: "Stopped",
      targets: "Reviewed targets",
      states: "Compared states",
      before: "Before",
      after: "After",
      findings: "Findings",
      reviewed: "Reviewed files",
      reviewedCount: (files, withFindings, without) =>
        `${plural(files, "file", "files")} (${withFindings} with findings, ${without} without findings)`,
      file: "File",
      change: "Change",
      noFindings: "No findings",
      criteria: "Criteria",
      criterion: "Criterion",
      notFinished: "Not finished",
      seconds: (hours, minutes, seconds) =>
        hours > 0 ? `${hours} h ${minutes} min ${seconds} s` : minutes > 0 ? `${minutes} min ${seconds} s` : `${seconds} s`,
      kinds: { paths: "Files", diff: "Diff" },
      statuses: { added: "Added", modified: "Modified", renamed: "Renamed", copied: "Copied", deleted: "Deleted" },
      name: "Name",
      revision: "Revision",
      branch: "Branch",
      repository: "Repository",
      workingTree: "Working tree"
    }
  }
}
