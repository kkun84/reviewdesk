import type { ResponseActionKind } from "../../core/finding-response.ts"
import type { UseCaseId } from "../../core/use-cases.ts"

export const COMMAND_USE_CASES = {
  "swarmReview.openSettings": "settings.open",
  "swarmReview.open": "snapshot.open",
  "swarmReview.openRun": "run.open",
  "swarmReview.openFileOverview": "run.open",
  "swarmReview.openWorkspaceFile": "workspace-file.open",
  "swarmReview.deleteRun": "run.delete",
  "swarmReview.revealRun": "run.reveal",
  "swarmReview.reply": "finding.respond",
  "swarmReview.closeAsCompleted": "finding.respond",
  "swarmReview.closeAsNotPlanned": "finding.respond",
  "swarmReview.reopen": "finding.respond",
  "swarmReview.openCurrent": "workspace-file.open",
  "swarmReview.applyFix": "fix.apply",
  "swarmReview.openCriterion": "criterion.open",
  "swarmReview.copyRun": "run.share",
  "swarmReview.importRun": "run.import-replies"
} as const satisfies Readonly<Record<`swarmReview.${string}`, UseCaseId>>

export type CommandId = keyof typeof COMMAND_USE_CASES

export const RESPONSE_COMMANDS = {
  comment: "swarmReview.reply",
  complete: "swarmReview.closeAsCompleted",
  reopen: "swarmReview.reopen",
  dismiss: "swarmReview.closeAsNotPlanned"
} as const satisfies Readonly<Record<ResponseActionKind, CommandId>>
