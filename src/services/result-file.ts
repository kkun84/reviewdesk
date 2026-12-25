import { DateTime, Effect, Result } from "effect"
import { parseSarif } from "../core/parse-run.ts"
import type { AuthorInput, Reply, ResponseActionKind } from "../core/finding-response.ts"
import {
  addParsedReply,
  editParsedReply,
  findingViews,
  mergeParsedReplies,
  openCount,
  parseRunLog,
  REPLY_ID_BYTES,
  replyFailureMessage,
  replyIdFrom,
  type Answered,
  type CurrentFiles,
  type FindingView,
  type ParsedLog,
  type ReplyFailure,
  type Rewritten
} from "../core/replies.ts"
import type { ReviewRun } from "../core/review-run.ts"
import { decodeText } from "../core/text.ts"
import {
  ClockBehind,
  ImportRejected,
  InvalidResultFile,
  MissingReplyText,
  ReplyRejected,
  type ImportError,
  type ReplyError,
  type ResultFileError
} from "./errors.ts"
import { Entropy, FileStore } from "./ports.ts"

interface FindingList {
  readonly open: number
  readonly findings: ReadonlyArray<FindingView>
}

export interface ReplyRequest {
  readonly resultFile: string
  readonly guid: string
  readonly author: AuthorInput
  readonly action: ResponseActionKind
  readonly text: string
}

interface Replied {
  readonly open: number
  readonly guid: string
  readonly reply: Reply
  readonly run: ReviewRun
}

interface EditRequest {
  readonly resultFile: string
  readonly guid: string
  readonly replyId: string
  readonly editor: AuthorInput
  readonly text: string
}

interface Imported {
  readonly imported: number
  readonly open: number
  readonly run: ReviewRun
}

export const readResultText = Effect.fn("readResultText")(function* (file: string) {
  const decoded = decodeText(yield* (yield* FileStore).read(file))

  return Result.isSuccess(decoded) ? decoded.success : yield* new InvalidResultFile({ file, detail: decoded.failure })
})

const replace = Effect.fn("replace")(function* (file: string, text: string) {
  yield* (yield* FileStore).replace(file, new TextEncoder().encode(text))
})

const parsedRun = (file: string, text: string): Effect.Effect<ReviewRun, InvalidResultFile> => {
  const parsed = parseSarif(text)

  return parsed.ok ? Effect.succeed(parsed.run) : Effect.fail(new InvalidResultFile({ file, detail: parsed.reason }))
}

export const loadRun = Effect.fn("loadRun")(function* (file: string) {
  return yield* parsedRun(file, yield* readResultText(file))
})

export const readCurrentFile = Effect.fn("readCurrentFile")(function* (path: string) {
  const store = yield* FileStore

  return (yield* store.exists(path)) ? Result.getOrUndefined(decodeText(yield* store.read(path))) : undefined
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

const parsedResult = (file: string, text: string): Effect.Effect<ParsedLog, InvalidResultFile> => {
  const parsed = parseRunLog(text)

  return Result.isSuccess(parsed) ? Effect.succeed(parsed.success) : Effect.fail(new InvalidResultFile({ file, detail: parsed.failure }))
}

const commit = Effect.fn("commit")(function* <E>(file: string, rewritten: Rewritten, conflict: (detail: string) => E) {
  const merged = mergeParsedReplies(yield* parsedResult(file, yield* readResultText(file)), rewritten.text)

  if (Result.isFailure(merged)) {
    return yield* Effect.fail(conflict(merged.failure))
  }

  yield* replace(file, merged.success.text)

  return merged.success.run
})

const rejected = (file: string, failure: ReplyFailure): MissingReplyText | ClockBehind | ReplyRejected => {
  if (failure.kind === "EmptyText") return new MissingReplyText({ notPlanned: failure.action === "dismiss" })

  const detail = replyFailureMessage(failure)

  return failure.kind === "BeforeLastReply" || failure.kind === "BeforeLastEdit"
    ? new ClockBehind({ file, detail })
    : new ReplyRejected({ file, detail })
}

const saveAnswer = Effect.fn("saveAnswer")(function* (file: string, guid: string, answer: Result.Result<Answered, ReplyFailure>) {
  if (Result.isFailure(answer)) {
    return yield* rejected(file, answer.failure)
  }

  const run = yield* commit(file, answer.success, (detail) => new ReplyRejected({ file, detail }))

  return { open: openCount(run), guid, reply: answer.success.reply, run } satisfies Replied
})

export const replyToFinding = Effect.fn("replyToFinding")(function* ({ resultFile, guid, author, action, text }: ReplyRequest) {
  const parsed = yield* parsedResult(resultFile, yield* readResultText(resultFile))
  const id = replyIdFrom(yield* (yield* Entropy).bytes(REPLY_ID_BYTES))
  const time = DateTime.formatIso(yield* DateTime.now)

  return yield* saveAnswer(resultFile, guid, addParsedReply(parsed, guid, { id, time, author, action, text }))
}) satisfies (request: ReplyRequest) => Effect.Effect<Replied, ReplyError, FileStore | Entropy>

export const saveReplyEdit = Effect.fn("saveReplyEdit")(function* ({ resultFile, guid, replyId, editor, text }: EditRequest) {
  const parsed = yield* parsedResult(resultFile, yield* readResultText(resultFile))
  const time = DateTime.formatIso(yield* DateTime.now)

  return yield* saveAnswer(resultFile, guid, editParsedReply(parsed, guid, replyId, { editor, time, text }))
}) satisfies (request: EditRequest) => Effect.Effect<Replied, ReplyError, FileStore>

export const importReplies = Effect.fn("importReplies")(function* (file: string, incoming: string) {
  const text = yield* readResultText(file)
  const before = yield* parsedResult(file, text)
  const merged = mergeParsedReplies(before, incoming)

  if (Result.isFailure(merged)) {
    return yield* new ImportRejected({ file, detail: merged.failure })
  }

  const run = yield* commit(file, merged.success, (detail) => new ImportRejected({ file, detail }))

  return { imported: merged.success.imported, open: openCount(run), run } satisfies Imported
}) satisfies (file: string, incoming: string) => Effect.Effect<Imported, ImportError, FileStore>
