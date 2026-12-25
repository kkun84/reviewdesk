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

const rewriteResult = Effect.fn("rewriteResult")(function* <A extends Rewritten, E>(
  file: string,
  change: (current: ParsedLog) => Effect.Effect<A, E>
) {
  let text = yield* readResultText(file)

  for (;;) {
    const rewritten = yield* change(yield* parsedResult(file, text))
    const latest = yield* readResultText(file)

    if (latest === text) {
      yield* replace(file, rewritten.text)

      return rewritten
    }

    text = latest
  }
})

const rejected = (file: string, failure: ReplyFailure): MissingReplyText | ClockBehind | ReplyRejected => {
  if (failure.kind === "EmptyText") return new MissingReplyText({ notPlanned: failure.action === "dismiss" })

  const detail = replyFailureMessage(failure)

  return failure.kind === "BeforeLastReply" || failure.kind === "BeforeLastEdit"
    ? new ClockBehind({ file, detail })
    : new ReplyRejected({ file, detail })
}

const saveAnswer = Effect.fn("saveAnswer")(function* (
  file: string,
  guid: string,
  answer: (current: ParsedLog, time: string) => Result.Result<Answered, ReplyFailure>
) {
  const { reply, run } = yield* rewriteResult(
    file,
    Effect.fnUntraced(function* (current) {
      const answered = answer(current, DateTime.formatIso(yield* DateTime.now))

      return Result.isSuccess(answered) ? answered.success : yield* rejected(file, answered.failure)
    })
  )

  return { open: openCount(run), guid, reply, run } satisfies Replied
})

export const replyToFinding = Effect.fn("replyToFinding")(function* ({ resultFile, guid, author, action, text }: ReplyRequest) {
  const id = replyIdFrom(yield* (yield* Entropy).bytes(REPLY_ID_BYTES))

  return yield* saveAnswer(resultFile, guid, (current, time) => addParsedReply(current, guid, { id, time, author, action, text }))
}) satisfies (request: ReplyRequest) => Effect.Effect<Replied, ReplyError, FileStore | Entropy>

export const saveReplyEdit = Effect.fn("saveReplyEdit")(function* ({ resultFile, guid, replyId, editor, text }: EditRequest) {
  return yield* saveAnswer(resultFile, guid, (current, time) => editParsedReply(current, guid, replyId, { editor, time, text }))
}) satisfies (request: EditRequest) => Effect.Effect<Replied, ReplyError, FileStore>

export const importReplies = Effect.fn("importReplies")(function* (file: string, incoming: string) {
  const { imported, run } = yield* rewriteResult(file, (current) =>
    Effect.fromResult(Result.mapError(mergeParsedReplies(current, incoming), (detail) => new ImportRejected({ file, detail })))
  )

  return { imported, open: openCount(run), run } satisfies Imported
}) satisfies (file: string, incoming: string) => Effect.Effect<Imported, ImportError, FileStore>
