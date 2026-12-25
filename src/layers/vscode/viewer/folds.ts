import type * as vscode from "vscode"
import { foldedLines } from "../../../core/folding.ts"
import { lineSpan, type LineSpan } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { reviewedFileAt } from "./reviewed-file.ts"

export const lastFilledLine = (document: vscode.TextDocument): number =>
  document.lineAt(document.lineCount - 1).isEmptyOrWhitespace ? document.lineCount - 1 : document.lineCount

export const foldsIn = (store: RunStore, document: vscode.TextDocument): ReadonlyArray<LineSpan> => {
  const reviewed = reviewedFileAt(store, document.uri)

  return reviewed === undefined
    ? []
    : foldedLines(
        lastFilledLine(document),
        reviewed.run.findings.filter(({ artifactIndex }) => artifactIndex === reviewed.artifact).map(({ region }) => lineSpan(region))
      )
}
