import { DateTime, Effect, Result } from "effect"
import { parseSarif } from "../core/parse-run.ts"
import { addReply, findingViews, openCount, type FindingView } from "../core/replies.ts"
import type { Author, FindingState, Reply } from "../core/review-run.ts"
import { decodeText } from "../core/text.ts"
import { InvalidResultFile, ReplyRejected, type ReplyError, type ResultFileError } from "./errors.ts"
import { FileStore } from "./ports.ts"

export interface FindingList {
  readonly open: number
  readonly findings: ReadonlyArray<FindingView>
}

export interface ReplyRequest {
  readonly resultFile: string
  readonly guid: string
  readonly author: Author
  readonly text: string
  readonly state?: FindingState
}

export interface Replied {
  readonly open: number
  readonly guid: string
  readonly reply: Reply
}

export const loadRun = Effect.fn("loadRun")(function* (file: string) {
  const parsed = parseSarif(decodeText(yield* (yield* FileStore).read(file)))

  return parsed.ok ? parsed.run : yield* new InvalidResultFile({ file, detail: parsed.reason })
})

export const listFindings = Effect.fn("listFindings")(function* (file: string) {
  const run = yield* loadRun(file)

  return { open: openCount(run), findings: findingViews(run) } satisfies FindingList
}) satisfies (file: string) => Effect.Effect<FindingList, ResultFileError, FileStore>

export const replyToFinding = Effect.fn("replyToFinding")(function* (request: ReplyRequest) {
  const store = yield* FileStore
  const file = request.resultFile
  const text = decodeText(yield* store.read(file))
  const time = DateTime.formatIso(yield* DateTime.now)

  const reply = { time, author: request.author, text: request.text, ...(request.state === undefined ? {} : { state: request.state }) }

  const updated = addReply(text, request.guid, reply)

  if (Result.isFailure(updated)) {
    return yield* new ReplyRejected({ file, detail: updated.failure })
  }

  const temporary = `${file}.tmp`
  yield* store.write(temporary, new TextEncoder().encode(updated.success.text))
  yield* store.rename(temporary, file)

  return { open: openCount(updated.success.run), guid: request.guid, reply } satisfies Replied
}) satisfies (request: ReplyRequest) => Effect.Effect<Replied, ReplyError, FileStore>
