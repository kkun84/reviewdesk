import * as vscode from "vscode"
import { Effect } from "effect"
import { fixAnchor } from "../../../core/fix.ts"
import { lineSpan } from "../../../core/review-run.ts"
import { readCurrentFile } from "../../../services/result-file.ts"
import { NotInWorkspace } from "../command-errors.ts"
import { inFolder } from "../workspace.ts"
import { findingPlace } from "./finding-place.ts"
import type { FindingTarget } from "./finding-thread.ts"
import { attemptOpen, criterionOpening, lineStart, openWith } from "./open.ts"

export const openCurrent = Effect.fn("openCurrent")(function* (target: FindingTarget) {
  const { finding, folder, file, uri, snapshot } = yield* findingPlace(target)
  const span = lineSpan(finding.region)
  const anchor = fixAnchor(snapshot, yield* inFolder(folder)(readCurrentFile(file)), span, finding.fix)

  if (anchor.kind === "deleted") return yield* new NotInWorkspace({ file })

  const { startLine } = anchor.kind === "current" ? anchor : span

  return yield* attemptOpen(file, () => vscode.window.showTextDocument(uri, { selection: lineStart(startLine - 1) }))
})

export const openCriterion = ({ run, guid, source }: FindingTarget) => {
  const criterion = run.findings.find((finding) => finding.guid === guid)?.ruleId

  return openWith(source, criterion === undefined ? undefined : criterionOpening(run, source, criterion, vscode.ViewColumn.Beside))
}
