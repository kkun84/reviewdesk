import { Schema } from "effect"
import type { Level, ReviewKind } from "../../../core/review-run.ts"

export const Language = Schema.Literals(["ja", "en"])

export interface Texts {
  readonly title: string
  readonly intro: string
  readonly pasteLabel: string
  readonly showPasted: string
  readonly invalid: (reason: string) => string
  readonly copy: string
  readonly copied: string
  readonly copyFailed: string
  readonly sarifText: string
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
    intro: "レビューの結果のSARIFファイル(.review-history/<実行ID>.sarif)の中身を貼り付けてください。",
    pasteLabel: "SARIFを貼り付ける",
    showPasted: "表示する",
    invalid: (reason) => `swarm-reviewの結果として読めません: ${reason}`,
    copy: "SARIFをコピー",
    copied: "コピーしました。",
    copyFailed: "コピーできませんでした。下の欄の中身を選んでコピーしてください。",
    sarifText: "SARIFの中身",
    openAnother: "別のSARIFを貼り付ける",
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
    intro: "Paste the contents of a review result SARIF file (.review-history/<run ID>.sarif).",
    pasteLabel: "Paste SARIF",
    showPasted: "Show",
    invalid: (reason) => `This is not a swarm-review result: ${reason}`,
    copy: "Copy SARIF",
    copied: "Copied.",
    copyFailed: "Could not copy. Select the contents of the box below and copy them.",
    sarifText: "SARIF contents",
    openAnother: "Paste another SARIF",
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
