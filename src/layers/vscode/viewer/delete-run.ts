import * as vscode from "vscode"
import { Effect } from "effect"
import type { FileAccessFailed, NotARun } from "../../../services/errors.ts"
import type { NoWorkspaceFolder } from "../command-errors.ts"
import { checkRun, deleteRun } from "../../../services/history.ts"
import { inFolder } from "../workspace.ts"

const confirm = (message: string, detail: string, action: string): Effect.Effect<boolean> =>
  Effect.promise(() => vscode.window.showWarningMessage(message, { modal: true, detail }, action)).pipe(
    Effect.map((answer) => answer === action)
  )

export const confirmAndDeleteRun = (
  folder: string,
  run: { readonly file: string; readonly id: string }
): Effect.Effect<boolean, FileAccessFailed | NoWorkspaceFolder | NotARun> =>
  inFolder(folder)(
    Effect.gen(function* () {
      yield* checkRun(run.file)

      const moved = yield* confirm(
        vscode.l10n.t("Delete the review {0}?", run.id),
        vscode.l10n.t("The result file {0} is moved to the trash. You can restore it from there.", run.file),
        vscode.l10n.t("Move to Trash")
      )

      if (!moved) {
        return false
      }

      const trashed = yield* deleteRun(run.file, { trash: true }).pipe(
        Effect.as(true),
        Effect.catchTag("FileAccessFailed", (error) =>
          Effect.logWarning("Could not move the review to the trash", error.detail).pipe(Effect.as(false))
        )
      )

      if (trashed) {
        return true
      }

      const deleted = yield* confirm(
        vscode.l10n.t("The review {0} could not be moved to the trash. Delete it permanently?", run.id),
        vscode.l10n.t("The result file {0} is deleted. You cannot undo this.", run.file),
        vscode.l10n.t("Delete Permanently")
      )

      if (!deleted) {
        return false
      }

      yield* deleteRun(run.file, { trash: false })

      return true
    })
  )
