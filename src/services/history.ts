import { Array as Arr, Effect, Order, Result } from "effect"
import { parseSarif } from "../core/parse-run.ts"
import { baseName, isDirectChild, joinPath } from "../core/paths.ts"
import { isResultFile, type ReviewRun } from "../core/review-run.ts"
import { runIdTime } from "../core/run-id.ts"
import { decodeText } from "../core/text.ts"
import { NotARun, type FileAccessFailed, type NoWorkspaceFolder } from "./errors.ts"
import { FileStore, Settings } from "./ports.ts"

export type RunContent = { readonly status: "complete"; readonly run: ReviewRun } | { readonly status: "invalid"; readonly reason: string }

export type RunEntry = RunContent & { readonly id: string; readonly file: string }

const startedAt = (entry: RunEntry): number =>
  entry.status === "complete" ? Date.parse(entry.run.startTime) : (runIdTime(entry.id)?.getTime() ?? Number.NEGATIVE_INFINITY)

const newestFirst: Order.Order<RunEntry> = Order.flip(
  Order.combineAll([
    Order.mapInput(Order.Number, startedAt),
    Order.mapInput(Order.String, (entry: RunEntry) => entry.id),
    Order.mapInput(Order.String, (entry: RunEntry) => entry.file)
  ])
)

export const sortRuns = <Entry extends RunEntry>(runs: ReadonlyArray<Entry>): ReadonlyArray<Entry> => Arr.sort(runs, newestFirst)

export const invalid = (reason: string): RunContent => ({ status: "invalid", reason })

const parseRun = (text: string): RunContent => {
  const parsed = parseSarif(text)

  return parsed.ok ? { status: "complete", run: parsed.run } : invalid(parsed.reason)
}

export const readRunFile = (file: string): Effect.Effect<RunContent, FileAccessFailed | NoWorkspaceFolder, FileStore> =>
  FileStore.pipe(
    Effect.flatMap((store) => store.read(file)),
    Effect.map((bytes) => Result.match(decodeText(bytes), { onSuccess: parseRun, onFailure: invalid }))
  )

const historyRoot = Effect.gen(function* () {
  return (yield* (yield* Settings).read).historyFolder
})

export const listRunFiles = Effect.fn("listRunFiles")(function* () {
  const store = yield* FileStore
  const root = yield* historyRoot
  const entries = yield* store.list(root)

  return entries.flatMap((entry) => (entry.type === "file" && isResultFile(entry.name) ? [joinPath(root, entry.name)] : []))
})

const runFile = Effect.fn("runFile")(function* (file: string) {
  return isDirectChild(file, yield* historyRoot) && isResultFile(baseName(file)) ? file : yield* new NotARun({ file })
})

export const checkRun = Effect.fn("checkRun")(function* (file: string) {
  return yield* runFile(file)
})

export const deleteRun = Effect.fn("deleteRun")(function* (file: string, options: { readonly trash: boolean }) {
  const run = yield* runFile(file)
  const store = yield* FileStore
  yield* options.trash ? store.trash(run) : store.remove(run)
})
