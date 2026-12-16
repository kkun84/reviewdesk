import type { DiffStatus, Level } from "../../../../core/review-run.ts"
import type { PanelTab } from "./state.ts"

type Count = (count: number) => string

export interface VscodeTexts {
  readonly menubar: { readonly file: string; readonly edit: string; readonly selection: string; readonly view: string; readonly go: string }
  readonly menubarLabel: string
  readonly back: string
  readonly forward: string
  readonly toggleSideBar: string
  readonly togglePanel: string
  readonly layoutControls: string
  readonly activityBar: string
  readonly accounts: string
  readonly manage: string
  readonly settingsItem: string
  readonly sideBarTitle: string
  readonly history: string
  readonly viewActions: string
  readonly openSettings: string
  readonly collapseAll: string
  readonly menu: string
  readonly closeEditor: string
  readonly closeAll: string
  readonly appearance: string
  readonly goToLine: string
  readonly goToFile: string
  readonly editorGroup: (index: number) => string
  readonly openEditors: string
  readonly overviewTab: string
  readonly tabTitle: (name: string, time: string) => string
  readonly preview: string
  readonly readOnly: string
  readonly closeTab: string
  readonly breadcrumbs: string
  readonly editorActions: string
  readonly openOverview: string
  readonly splitEditor: string
  readonly toggleInline: string
  readonly glyph: (line: number) => string
  readonly thread: (comments: number, start: number, end: number, title: string) => string
  readonly collapse: string
  readonly openCriterion: string
  readonly replyPrompt: string
  readonly placeholder: string
  readonly moveHint: string
  readonly panelTabs: Readonly<Record<PanelTab, string>>
  readonly panelTitle: string
  readonly filter: string
  readonly maximizePanel: string
  readonly hidePanel: string
  readonly noComments: string
  readonly noProblems: string
  readonly noPorts: string
  readonly lineLabel: (start: number, end: number) => string
  readonly replies: Count
  readonly lastReplyFrom: (name: string) => string
  readonly problems: (counts: Readonly<Record<Level, number>>) => string
  readonly lineColumn: (line: number, column: number) => string
  readonly spaces: string
  readonly notifications: string
  readonly clearNotification: string
  readonly copyResult: string
  readonly cancel: string
  readonly close: string
  readonly settingsTitle: string
  readonly settingsFound: string
  readonly user: string
  readonly workspace: string
  readonly extensions: string
  readonly authorSetting: string
  readonly authorDescription: string
  readonly quickLine: (lines: number) => string
  readonly quickLineGo: (line: number) => string
  readonly quickFile: string
  readonly quickNoMatch: string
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
    menubar: { file: "ファイル(F)", edit: "編集(E)", selection: "選択(S)", view: "表示(V)", go: "移動(G)" },
    menubarLabel: "アプリケーション メニュー",
    back: "前に戻る (Alt+LeftArrow)",
    forward: "次に進む (Alt+RightArrow)",
    toggleSideBar: "プライマリ サイド バーの切り替え (Ctrl+B)",
    togglePanel: "パネルの切り替え (Ctrl+J)",
    layoutControls: "タイトル操作",
    activityBar: "アクティブ ビュー スイッチャー",
    accounts: "アカウント",
    manage: "管理",
    settingsItem: "設定",
    sideBarTitle: "Swarm Review: レビュー履歴",
    history: "レビュー履歴",
    viewActions: "Swarm Review: レビュー履歴 アクション",
    openSettings: "設定を開く",
    collapseAll: "すべて折りたたむ",
    menu: "コンテキスト メニュー",
    closeEditor: "エディターを閉じる",
    closeAll: "すべてのエディターを閉じる",
    appearance: "外観",
    goToLine: "行/列に移動...",
    goToFile: "ファイルに移動...",
    editorGroup: (index) => `エディター グループ ${index}`,
    openEditors: "開いているエディター",
    overviewTab: "レビューの概要",
    tabTitle: (name, time) => `${name} (レビュー${time})`,
    preview: "プレビュー",
    readOnly: "読み取り専用",
    closeTab: "閉じる (Ctrl+F4)",
    breadcrumbs: "階層リンク",
    editorActions: "エディター操作",
    openOverview: "レビューの概要を開く",
    splitEditor: "エディターを右に分割 (Ctrl+¥)",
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
    panelTabs: {
      problems: "問題",
      output: "出力",
      debug: "デバッグ コンソール",
      terminal: "ターミナル",
      ports: "ポート",
      comments: "コメント"
    },
    panelTitle: "パネル",
    filter: "フィルター (例: text, author)",
    maximizePanel: "パネル サイズの最大化",
    hidePanel: "パネルを非表示",
    noComments: "このワークスペースにコメントはまだありません。",
    noProblems: "ワークスペースで問題は検出されていません。",
    noPorts: "転送されたポートはありません。",
    lineLabel: (start, end) => (start === end ? `[行: ${start}]` : `[行: ${start}-${end}]`),
    replies: (count) => `${count} 件の返信`,
    lastReplyFrom: (name) => `${name} からの最後の返信`,
    problems: (counts) => `エラー: ${counts.error}、警告: ${counts.warning}`,
    lineColumn: (line, column) => `行 ${line}、列 ${column}`,
    spaces: "スペース: 4",
    notifications: "通知",
    clearNotification: "通知のクリア",
    copyResult: "結果をコピー",
    cancel: "キャンセル",
    close: "閉じる",
    settingsTitle: "設定",
    settingsFound: "1 個の設定が見つかりました",
    user: "ユーザー",
    workspace: "ワークスペース",
    extensions: "拡張機能",
    authorSetting: "Author Name",
    authorDescription: "返信と状態の変更に書くあなたの名前。名前を入れるまで返信できません。",
    quickLine: (lines) => `行番号を入力して (1 - ${lines}) に移動してください。`,
    quickLineGo: (line) => `'Enter' キーを押して行 ${line} に移動します。`,
    quickFile: "ファイル名を検索 (行に移動するには ':' を付加します)",
    quickNoMatch: "一致する結果はありません",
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
    menubar: { file: "File", edit: "Edit", selection: "Selection", view: "View", go: "Go" },
    menubarLabel: "Application Menu",
    back: "Go Back (Alt+LeftArrow)",
    forward: "Go Forward (Alt+RightArrow)",
    toggleSideBar: "Toggle Primary Side Bar (Ctrl+B)",
    togglePanel: "Toggle Panel (Ctrl+J)",
    layoutControls: "Title actions",
    activityBar: "Active View Switcher",
    accounts: "Accounts",
    manage: "Manage",
    settingsItem: "Settings",
    sideBarTitle: "Swarm Review: Review History",
    history: "Review History",
    viewActions: "Swarm Review: Review History actions",
    openSettings: "Open Settings",
    collapseAll: "Collapse All",
    menu: "Context menu",
    closeEditor: "Close Editor",
    closeAll: "Close All Editors",
    appearance: "Appearance",
    goToLine: "Go to Line/Column...",
    goToFile: "Go to File...",
    editorGroup: (index) => `Editor Group ${index}`,
    openEditors: "Open Editors",
    overviewTab: "Review Overview",
    tabTitle: (name, time) => `${name} (review ${time})`,
    preview: "Preview",
    readOnly: "Read-only",
    closeTab: "Close (Ctrl+F4)",
    breadcrumbs: "Breadcrumbs",
    editorActions: "Editor actions",
    openOverview: "Open Review Overview",
    splitEditor: "Split Editor Right (Ctrl+\\)",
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
    panelTabs: {
      problems: "Problems",
      output: "Output",
      debug: "Debug Console",
      terminal: "Terminal",
      ports: "Ports",
      comments: "Comments"
    },
    panelTitle: "Panel",
    filter: "Filter (e.g. text, author)",
    maximizePanel: "Maximize Panel Size",
    hidePanel: "Hide Panel",
    noComments: "No comments have been added to this workspace yet.",
    noProblems: "No problems have been detected in the workspace.",
    noPorts: "No forwarded ports.",
    lineLabel: (start, end) => (start === end ? `[Ln ${start}]` : `[Ln ${start}-${end}]`),
    replies: (count) => plural(count, "reply", "replies"),
    lastReplyFrom: (name) => `Last reply from ${name}`,
    problems: (counts) => `Errors: ${counts.error}, Warnings: ${counts.warning}`,
    lineColumn: (line, column) => `Ln ${line}, Col ${column}`,
    spaces: "Spaces: 4",
    notifications: "Notifications",
    clearNotification: "Clear Notification",
    copyResult: "Copy Review Result",
    cancel: "Cancel",
    close: "Close",
    settingsTitle: "Settings",
    settingsFound: "1 Setting Found",
    user: "User",
    workspace: "Workspace",
    extensions: "Extensions",
    authorSetting: "Author Name",
    authorDescription: "Your name written in replies and state changes. You cannot reply until you enter it.",
    quickLine: (lines) => `Type a line number between 1 and ${lines} to navigate to.`,
    quickLineGo: (line) => `Press 'Enter' to go to line ${line}.`,
    quickFile: "Search files by name (append : to go to line)",
    quickNoMatch: "No matching results",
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
