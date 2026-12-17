import { DateTime, Effect, Result } from "effect"
import { findingTable, toCsv } from "../core/finding-table.ts"
import { parseSarif } from "../core/parse-run.ts"
import type { AuthorInput, Reply, ResponseActionKind } from "../core/finding-response.ts"
import {
  addReply,
  findingViews,
  mergeParsedReplies,
  openCount,
  parseRunLog,
  replyFailureMessage,
  type CurrentFiles,
  type FindingView,
  type ReplyFailure
} from "../core/replies.ts"
import type { ReviewRun } from "../core/review-run.ts"
import { decodeText } from "../core/text.ts"
import {
  ImportRejected,
  InvalidResultFile,
  MissingReplyText,
  ReplyRejected,
  type ImportError,
  type ReplyError,
  type ResultFileError
} from "./errors.ts"
import { FileStore } from "./ports.ts"

interface FindingList {
  readonly open: number
  readonly findings: ReadonlyArray<FindingView>
}

interface ReplyRequest {
  readonly resultFile: string
  readonly guid: string
  readonly author: AuthorInput
  readonly action: ResponseActionKind
  readonly text: string
}

export interface Replied {
  readonly open: number
  readonly guid: string
  readonly reply: Reply
}

export interface Exported {
  readonly rows: number
}

interface Imported {
  readonly added: number
  readonly open: number
}

export const readResultText = Effect.fn("readResultText")(function* (file: string) {
  return decodeText(yield* (yield* FileStore).read(file))
})

const replace = Effect.fn("replace")(function* (file: string, text: string) {
  yield* (yield* FileStore).replace(file, new TextEncoder().encode(text))
})

const replyCount = (run: ReviewRun): number => run.findings.reduce((sum, finding) => sum + finding.replies.length, 0)

const parsedRun = (file: string, text: string): Effect.Effect<ReviewRun, InvalidResultFile> => {
  const parsed = parseSarif(text)

  return parsed.ok ? Effect.succeed(parsed.run) : Effect.fail(new InvalidResultFile({ file, detail: parsed.reason }))
}

export const loadRun = Effect.fn("loadRun")(function* (file: string) {
  return yield* parsedRun(file, yield* readResultText(file))
})

export const readCurrentFile = Effect.fn("readCurrentFile")(function* (path: string) {
  const store = yield* FileStore

  return (yield* store.exists(path)) ? decodeText(yield* store.read(path)) : undefined
})

const currentFiles = Effect.fn("currentFiles")(function* (run: ReviewRun) {
  const files = new Set(findingViews(run).flatMap((view) => (view.workspaceFile === undefined ? [] : [view.workspaceFile])))

  const read = Effect.fn("readCurrent")(function* (path: string) {
    return [path, yield* readCurrentFile(path)] as const
  })

  return new Map(yield* Effect.forEach(files, read, { concurrency: 16 })) satisfies CurrentFiles
})

export const listFindings = Effect.fn("listFindings")(function* (file: string) {
  const run = yield* loadRun(file)

  return { open: openCount(run), findings: findingViews(run, yield* currentFiles(run)) } satisfies FindingList
}) satisfies (file: string) => Effect.Effect<FindingList, ResultFileError, FileStore>

export const exportTable = Effect.fn("exportTable")(function* (file: string, output: string) {
  const table = findingTable(findingViews(yield* loadRun(file)))

  yield* replace(output, toCsv(table))

  return { rows: table.length - 1 } satisfies Exported
})

interface RepliedRun extends Replied {
  readonly run: ReviewRun
}

const rejected = (file: string, failure: ReplyFailure): MissingReplyText | ReplyRejected =>
  failure.kind === "EmptyText"
    ? new MissingReplyText({ notPlanned: failure.action === "dismiss" })
    : new ReplyRejected({ file, detail: replyFailureMessage(failure) })

export const writeReply = Effect.fn("writeReply")(function* (request: ReplyRequest) {
  const file = request.resultFile
  const text = yield* readResultText(file)
  const time = DateTime.formatIso(yield* DateTime.now)
  const updated = addReply(text, request.guid, { time, author: request.author, action: request.action, text: request.text })

  if (Result.isFailure(updated)) {
    return yield* rejected(file, updated.failure)
  }

  const { run, reply } = updated.success

  yield* replace(file, updated.success.text)

  return { open: openCount(run), guid: request.guid, reply, run } satisfies RepliedRun
}) satisfies (request: ReplyRequest) => Effect.Effect<RepliedRun, ReplyError, FileStore>

export const replyToFinding = Effect.fn("replyToFinding")(function* (request: ReplyRequest) {
  const { open, guid, reply } = yield* writeReply(request)

  return { open, guid, reply } satisfies Replied
}) satisfies (request: ReplyRequest) => Effect.Effect<Replied, ReplyError, FileStore>

export const importReplies = Effect.fn("importReplies")(function* (file: string, incoming: string) {
  const text = yield* readResultText(file)
  const before = parseRunLog(text)

  if (Result.isFailure(before)) {
    return yield* new InvalidResultFile({ file, detail: before.failure })
  }

  const merged = mergeParsedReplies(before.success, incoming)

  if (Result.isFailure(merged)) {
    return yield* new ImportRejected({ file, detail: merged.failure })
  }

  yield* replace(file, merged.success.text)

  return { added: replyCount(merged.success.run) - replyCount(before.success.run), open: openCount(merged.success.run) } satisfies Imported
}) satisfies (file: string, incoming: string) => Effect.Effect<Imported, ImportError, FileStore>
