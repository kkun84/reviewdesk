import { Schema } from "effect"
import type { FileAccessFailed, ImportError, NotARun, ReplyError } from "../../services/errors.ts"

export class NoWorkspaceFolder extends Schema.TaggedError<NoWorkspaceFolder, { readonly brand: unique symbol }>()(
  "NoWorkspaceFolder",
  {}
) {}

export class InvalidCommandArguments extends Schema.TaggedError<InvalidCommandArguments, { readonly brand: unique symbol }>()(
  "InvalidCommandArguments",
  { detail: Schema.String }
) {}

export class NotInWorkspace extends Schema.TaggedError<NotInWorkspace, { readonly brand: unique symbol }>()("NotInWorkspace", {
  file: Schema.String
}) {}

export class UnexpectedFailure extends Schema.TaggedError<UnexpectedFailure, { readonly brand: unique symbol }>()(
  "UnexpectedFailure",
  {}
) {}

export class FixOutdated extends Schema.TaggedError<FixOutdated, { readonly brand: unique symbol }>()("FixOutdated", {
  file: Schema.String
}) {}

export type CommandError =
  | NoWorkspaceFolder
  | InvalidCommandArguments
  | NotInWorkspace
  | UnexpectedFailure
  | FixOutdated
  | FileAccessFailed
  | NotARun
  | ReplyError
  | ImportError
