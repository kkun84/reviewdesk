import { Schema } from "effect"
import type { Level, ReviewKind } from "../../../core/review-run.ts"

export const Language = Schema.Literals(["ja", "en"])

export interface Texts {
  readonly title: string
  readonly intro: string
  readonly chooseFile: string
  readonly pasteLabel: string
  readonly showPasted: string
  readonly reading: (name: string) => string
  readonly readFailed: (name: string) => string
  readonly invalid: (reason: string) => string
  readonly pastedName: string
  readonly copy: string
  readonly copied: string
  readonly copyFailed: string
  readonly sarifText: string
  readonly download: string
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
}

export const TEXTS: Readonly<Record<typeof Language.Type, Texts>> = {
  ja: {
    title: "swarm-reviewの結果",
    intro: "レビューの結果のSARIFファイル(.review-history/<実行ID>.sarif)を選ぶか、その中身を貼り付けてください。",
    chooseFile: "SARIFファイルを選ぶ",
    pasteLabel: "SARIFを貼り付ける",
    showPasted: "表示する",
    reading: (name) => `${name}を読み込んでいます…`,
    readFailed: (name) => `${name}を読み込めませんでした。`,
    invalid: (reason) => `swarm-reviewの結果として読めません: ${reason}`,
    pastedName: "review.sarif",
    copy: "SARIFをコピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。下の欄の中身を選んでコピーしてください。",
    sarifText: "SARIFの中身",
    download: "SARIFをダウンロード",
    openAnother: "別の結果を開く",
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
    line: "行"
  },
  en: {
    title: "swarm-review results",
    intro: "Choose a review result SARIF file (.review-history/<run ID>.sarif), or paste its contents.",
    chooseFile: "Choose a SARIF file",
    pasteLabel: "Paste SARIF",
    showPasted: "Show",
    reading: (name) => `Reading ${name}…`,
    readFailed: (name) => `Could not read ${name}.`,
    invalid: (reason) => `This is not a swarm-review result: ${reason}`,
    pastedName: "review.sarif",
    copy: "Copy SARIF",
    copied: "Copied.",
    copyFailed: "Could not copy. Select the contents of the box below and copy them.",
    sarifText: "SARIF contents",
    download: "Download SARIF",
    openAnother: "Open another result",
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
    line: "Line"
  }
}
