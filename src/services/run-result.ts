import { DateTime, Effect, Option } from "effect"
import { isUtcDateTime, UTC_DATE_TIME_EXPECTED } from "../core/json-reader.ts"
import { isSafeRelativePath, normalizePath } from "../core/paths.ts"
import { resultFile, type ReviewRun } from "../core/review-run.ts"
import { runId } from "../core/run-id.ts"
import { renderSarif } from "../core/write-run.ts"
import { FileAccessFailed, InvalidTarget } from "./errors.ts"
import { Entropy, FileStore } from "./ports.ts"

const RUN_ID_ATTEMPTS = 16

export const checkedHistoryFolder = (path: string): Effect.Effect<string, InvalidTarget> => {
  const folder = normalizePath(path)

  return isSafeRelativePath(folder)
    ? Effect.succeed(folder)
    : Effect.fail(new InvalidTarget({ detail: `--historyにはワークスペース内のフォルダを相対パスで指定してください(${path})` }))
}

export const checkedStartTime = (startTime: string, now: DateTime.Utc): Effect.Effect<DateTime.Utc, InvalidTarget> => {
  const started = isUtcDateTime(startTime) ? DateTime.make(startTime) : Option.none()

  if (Option.isNone(started)) {
    return Effect.fail(new InvalidTarget({ detail: `--start-timeが${UTC_DATE_TIME_EXPECTED}(${startTime})` }))
  }

  return DateTime.isGreaterThan(started.value, now)
    ? Effect.fail(new InvalidTarget({ detail: `--start-timeが現在時刻より後です(${startTime})` }))
    : Effect.succeed(started.value)
}

const newResultFile = Effect.fn("newResultFile")(function* (historyFolder: string, time: DateTime.Utc) {
  const store = yield* FileStore
  const entropy = yield* Entropy

  for (let attempt = 0; attempt < RUN_ID_ATTEMPTS; attempt += 1) {
    const [high = 0, low = 0] = yield* entropy.bytes(2)
    const file = resultFile(historyFolder, runId(DateTime.toDateUtc(time), high * 256 + low))

    if (!(yield* store.exists(file))) return file
  }

  return yield* new FileAccessFailed({ path: historyFolder, detail: "新しい実行IDを決められませんでした" })
})

export const writeRun = Effect.fn("writeRun")(function* (historyFolder: string, time: DateTime.Utc, run: ReviewRun) {
  const file = yield* newResultFile(historyFolder, time)
  yield* (yield* FileStore).replace(file, new TextEncoder().encode(renderSarif(run)))

  return file
})
