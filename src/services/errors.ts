import { Schema } from "effect"

export class NoWorkspaceFolder extends Schema.TaggedError<NoWorkspaceFolder, { readonly brand: unique symbol }>()(
  "NoWorkspaceFolder",
  {}
) {}

export class FileAccessFailed extends Schema.TaggedError<FileAccessFailed, { readonly brand: unique symbol }>()("FileAccessFailed", {
  path: Schema.String,
  detail: Schema.String
}) {}

export class NoCriteria extends Schema.TaggedError<NoCriteria, { readonly brand: unique symbol }>()("NoCriteria", {
  folder: Schema.String
}) {}

export class InvalidTarget extends Schema.TaggedError<InvalidTarget, { readonly brand: unique symbol }>()("InvalidTarget", {
  detail: Schema.String
}) {}

export class InvalidCriteria extends Schema.TaggedError<InvalidCriteria, { readonly brand: unique symbol }>()("InvalidCriteria", {
  errors: Schema.Array(Schema.String)
}) {}

export class InvalidManifest extends Schema.TaggedError<InvalidManifest, { readonly brand: unique symbol }>()("InvalidManifest", {
  workDirectory: Schema.String,
  detail: Schema.String
}) {}

export class InvalidFindings extends Schema.TaggedError<InvalidFindings, { readonly brand: unique symbol }>()("InvalidFindings", {
  errors: Schema.Array(Schema.String),
  missing: Schema.Array(Schema.String)
}) {}

export class MissingFindings extends Schema.TaggedError<MissingFindings, { readonly brand: unique symbol }>()("MissingFindings", {
  criteria: Schema.Array(Schema.String)
}) {}

export class UnknownFindingsFile extends Schema.TaggedError<UnknownFindingsFile, { readonly brand: unique symbol }>()(
  "UnknownFindingsFile",
  {
    workDirectory: Schema.String,
    findings: Schema.String
  }
) {}

export class InvalidCommandArguments extends Schema.TaggedError<InvalidCommandArguments, { readonly brand: unique symbol }>()(
  "InvalidCommandArguments",
  {
    command: Schema.String,
    detail: Schema.String
  }
) {}

export class NotARun extends Schema.TaggedError<NotARun, { readonly brand: unique symbol }>()("NotARun", {
  file: Schema.String
}) {}

export class NotInWorkspace extends Schema.TaggedError<NotInWorkspace, { readonly brand: unique symbol }>()("NotInWorkspace", {
  file: Schema.String
}) {}

export class UnexpectedFailure extends Schema.TaggedError<UnexpectedFailure, { readonly brand: unique symbol }>()("UnexpectedFailure", {
  command: Schema.String
}) {}

export class InvalidResultFile extends Schema.TaggedError<InvalidResultFile, { readonly brand: unique symbol }>()("InvalidResultFile", {
  file: Schema.String,
  detail: Schema.String
}) {}

export class ReviewBoardRequestFailed extends Schema.TaggedError<ReviewBoardRequestFailed, { readonly brand: unique symbol }>()(
  "ReviewBoardRequestFailed",
  {
    request: Schema.String,
    detail: Schema.String
  }
) {}

export class DraftReviewExists extends Schema.TaggedError<DraftReviewExists, { readonly brand: unique symbol }>()("DraftReviewExists", {
  reviewRequest: Schema.Finite
}) {}

export class NotPostable extends Schema.TaggedError<NotPostable, { readonly brand: unique symbol }>()("NotPostable", {
  errors: Schema.Array(Schema.String)
}) {}

export class MissingApiToken extends Schema.TaggedError<MissingApiToken, { readonly brand: unique symbol }>()("MissingApiToken", {
  variable: Schema.String
}) {}

export class ReplyRejected extends Schema.TaggedError<ReplyRejected, { readonly brand: unique symbol }>()("ReplyRejected", {
  file: Schema.String,
  detail: Schema.String
}) {}

export class ImportRejected extends Schema.TaggedError<ImportRejected, { readonly brand: unique symbol }>()("ImportRejected", {
  file: Schema.String,
  detail: Schema.String
}) {}

export class MissingReplyText extends Schema.TaggedError<MissingReplyText, { readonly brand: unique symbol }>()("MissingReplyText", {
  notPlanned: Schema.Boolean
}) {}

export class FixOutdated extends Schema.TaggedError<FixOutdated, { readonly brand: unique symbol }>()("FixOutdated", {
  file: Schema.String
}) {}

export type BeginError = NoWorkspaceFolder | FileAccessFailed | NoCriteria | InvalidCriteria | InvalidTarget

export type FinishError = NoWorkspaceFolder | FileAccessFailed | InvalidManifest | InvalidFindings | MissingFindings

export type CheckError = NoWorkspaceFolder | FileAccessFailed | InvalidManifest | InvalidFindings | UnknownFindingsFile

export type CommandError =
  | NoWorkspaceFolder
  | FileAccessFailed
  | NotARun
  | NotInWorkspace
  | InvalidCommandArguments
  | UnexpectedFailure
  | InvalidResultFile
  | ReplyRejected
  | ImportRejected
  | MissingReplyText
  | FixOutdated

export type ReviewBoardError = ResultFileError | ReviewBoardRequestFailed | DraftReviewExists | NotPostable

export type ResultFileError = NoWorkspaceFolder | FileAccessFailed | InvalidResultFile

export type ReplyError = ResultFileError | ReplyRejected | MissingReplyText

export type ImportError = ResultFileError | ImportRejected
