import * as vscode from "vscode"
import { flow, Match } from "effect"
import { baseName } from "../../core/paths.ts"
import type { CommandError } from "./command-errors.ts"

const failureText = Match.type<CommandError>().pipe(
  Match.tagsExhaustive({
    NoWorkspaceFolder: () => vscode.l10n.t("Open a folder to see the review history."),
    FileAccessFailed: (error) => vscode.l10n.t("Could not access {0}.", error.path),
    NotARun: (error) => vscode.l10n.t("{0} is not a review in the history folder.", error.file),
    NotInWorkspace: (error) => vscode.l10n.t("{0} is not in the workspace.", error.file),
    InvalidCommandArguments: () => vscode.l10n.t("Invalid arguments for this command."),
    UnexpectedFailure: () => vscode.l10n.t("The command failed. See the log for details."),
    InvalidResultFile: (error) => vscode.l10n.t("Could not load the result file {0}.", baseName(error.file)),
    ReplyRejected: (error) => vscode.l10n.t("Could not write the reply to {0}.", baseName(error.file)),
    ClockBehind: () => vscode.l10n.t("The last reply or edit is later than the clock of this computer. Check the clock and try again."),
    ImportRejected: (error) =>
      vscode.l10n.t(
        "Could not import the clipboard into {0}. Check that the clipboard has a result of the same review.",
        baseName(error.file)
      ),
    MissingReplyText: (error) =>
      error.notPlanned ? vscode.l10n.t("Write the reason for closing as not planned.") : vscode.l10n.t("Write a reply."),
    FixOutdated: (error) =>
      vscode.l10n.t("The lines of this finding in {0} changed after the review, so the suggested change cannot be applied.", error.file)
  })
)

const withoutLinks = (text: string): string => text.replaceAll("](", "] (")

export const errorMessage = flow(failureText, withoutLinks)

export const hasLoggedDetail = Match.type<CommandError>().pipe(
  Match.tags({
    UnexpectedFailure: () => true,
    FileAccessFailed: () => true,
    InvalidCommandArguments: () => true,
    InvalidResultFile: () => true,
    ReplyRejected: () => true,
    ClockBehind: () => true,
    ImportRejected: () => true
  }),
  Match.orElse(() => false)
)
