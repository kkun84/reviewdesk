import type { ResponseActionKind } from "../../core/finding-response.ts"
import type { UseCaseId } from "../../core/use-cases.ts"

export const COMMAND_USE_CASES = {
  "reviewdesk.openSettings": "settings.open",
  "reviewdesk.open": "snapshot.open",
  "reviewdesk.openOverviewCriterion": "criterion.open",
  "reviewdesk.openFileOverview": "run.open",
  "reviewdesk.openWorkspaceFile": "workspace-file.open",
  "reviewdesk.deleteRun": "run.delete",
  "reviewdesk.revealRun": "run.reveal",
  "reviewdesk.reply": "finding.respond",
  "reviewdesk.closeAsCompleted": "finding.respond",
  "reviewdesk.closeAsNotPlanned": "finding.respond",
  "reviewdesk.reopen": "finding.respond",
  "reviewdesk.editReply": "finding.edit-reply",
  "reviewdesk.saveReply": "finding.edit-reply",
  "reviewdesk.cancelEdit": "finding.edit-reply",
  "reviewdesk.showReplyHistory": "finding.view-history",
  "reviewdesk.openCurrent": "workspace-file.open",
  "reviewdesk.applyFix": "fix.apply",
  "reviewdesk.openCriterion": "criterion.open",
  "reviewdesk.previousFinding": "finding.navigate",
  "reviewdesk.nextFinding": "finding.navigate",
  "reviewdesk.copyRun": "run.share",
  "reviewdesk.importRun": "run.import-replies"
} as const satisfies Readonly<Record<`reviewdesk.${string}`, UseCaseId>>

export type CommandId = keyof typeof COMMAND_USE_CASES

export const RESPONSE_COMMANDS = {
  comment: "reviewdesk.reply",
  complete: "reviewdesk.closeAsCompleted",
  reopen: "reviewdesk.reopen",
  dismiss: "reviewdesk.closeAsNotPlanned"
} as const satisfies Readonly<Record<ResponseActionKind, CommandId>>
