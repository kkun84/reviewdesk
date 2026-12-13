import { DateTime, Effect, Result } from "effect"
import { findingTable, toCsv } from "../core/finding-table.ts"
import { parseSarif } from "../core/parse-run.ts"
import { addReply, findingViews, mergeReplies, openCount, type CurrentFiles, type FindingView } from "../core/replies.ts"
import type { Author, FindingState, Reply, ReviewRun } from "../core/review-run.ts"
import { decodeText } from "../core/text.ts"
import { ImportRejected, InvalidResultFile, ReplyRejected, type ImportError, type ReplyError, type ResultFileError } from "./errors.ts"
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

export interface Exported {
  readonly rows: number
}

export interface Imported {
  readonly added: number
  readonly open: number
}

export const readResultText = Effect.fn("readResultText")(function* (file: string) {
  return decodeText(yield* (yield* FileStore).read(file))
})

const replace = Effect.fn("replace")(function* (file: string, text: string) {
  const store = yield* FileStore
  const temporary = `${file}.tmp`
  yield* store.write(temporary, new TextEncoder().encode(text))
  yield* store.rename(temporary, file)
})

const replyCount = (run: ReviewRun): number => run.findings.reduce((sum, finding) => sum + finding.replies.length, 0)

const parsedRun = (file: string, text: string): Effect.Effect<ReviewRun, InvalidResultFile> => {
  const parsed = parseSarif(text)

  return parsed.ok ? Effect.succeed(parsed.run) : Effect.fail(new InvalidResultFile({ file, detail: parsed.reason }))
}

export const loadRun = Effect.fn("loadRun")(function* (file: string) {
  return yield* parsedRun(file, yield* readResultText(file))
})

export const currentFiles = Effect.fn("currentFiles")(function* (run: ReviewRun) {
  const store = yield* FileStore
  const files = new Set(findingViews(run).flatMap((view) => (view.workspaceFile === undefined ? [] : [view.workspaceFile])))

  const read = Effect.fn("readCurrent")(function* (path: string) {
    return [path, (yield* store.exists(path)) ? decodeText(yield* store.read(path)) : undefined] as const
  })

  return new Map(yield* Effect.forEach(files, read)) satisfies CurrentFiles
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

export const replyToFinding = Effect.fn("replyToFinding")(function* (request: ReplyRequest) {
  const file = request.resultFile
  const text = yield* readResultText(file)
  const time = DateTime.formatIso(yield* DateTime.now)

  const reply = { time, author: request.author, text: request.text, ...(request.state === undefined ? {} : { state: request.state }) }

  const updated = addReply(text, request.guid, reply)

  if (Result.isFailure(updated)) {
    return yield* new ReplyRejected({ file, detail: updated.failure })
  }

  yield* replace(file, updated.success.text)

  return { open: openCount(updated.success.run), guid: request.guid, reply } satisfies Replied
}) satisfies (request: ReplyRequest) => Effect.Effect<Replied, ReplyError, FileStore>

export const importReplies = Effect.fn("importReplies")(function* (file: string, incoming: string) {
  const text = yield* readResultText(file)
  const before = yield* parsedRun(file, text)
  const merged = mergeReplies(text, incoming)

  if (Result.isFailure(merged)) {
    return yield* new ImportRejected({ file, detail: merged.failure })
  }

  yield* replace(file, merged.success.text)

  return { added: replyCount(merged.success.run) - replyCount(before), open: openCount(merged.success.run) } satisfies Imported
}) satisfies (file: string, incoming: string) => Effect.Effect<Imported, ImportError, FileStore>
