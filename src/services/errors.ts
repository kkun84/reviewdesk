import { Schema } from "effect"

export class FileAccessFailed extends Schema.TaggedError<FileAccessFailed, { readonly brand: unique symbol }>()("FileAccessFailed", {
  path: Schema.String,
  detail: Schema.String
}) {}

export class InvalidTarget extends Schema.TaggedError<InvalidTarget, { readonly brand: unique symbol }>()("InvalidTarget", {
  detail: Schema.String
}) {}

export class InvalidFindings extends Schema.TaggedError<InvalidFindings, { readonly brand: unique symbol }>()("InvalidFindings", {
  errors: Schema.Array(Schema.String)
}) {}

export class NotARun extends Schema.TaggedError<NotARun, { readonly brand: unique symbol }>()("NotARun", {
  file: Schema.String
}) {}

export class InvalidResultFile extends Schema.TaggedError<InvalidResultFile, { readonly brand: unique symbol }>()("InvalidResultFile", {
  file: Schema.String,
  detail: Schema.String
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

export class WrongWorkspace extends Schema.TaggedError<WrongWorkspace, { readonly brand: unique symbol }>()("WrongWorkspace", {
  folder: Schema.String
}) {}

export type RecordError = FileAccessFailed | InvalidTarget | InvalidFindings

type ResultFileError = FileAccessFailed | InvalidResultFile

export type FindingListError = ResultFileError | WrongWorkspace

export type ReplyError = ResultFileError | ReplyRejected | MissingReplyText

export type ImportError = ResultFileError | ImportRejected
