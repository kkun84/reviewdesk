import { DateTime, Effect, Result } from "effect"
import { assemble, guidBytesFor } from "../core/assemble.ts"
import { runProblemMessage, type Tool } from "../core/review-run.ts"
import type { RecordError } from "./errors.ts"
import { Entropy, type FileStore, type InputFiles } from "./ports.ts"
import { orInvalid, prepareRun } from "./prepare-run.ts"
import { loadFindings, type FindingsInput } from "./run-findings.ts"
import { checkedHistoryFolder, checkedStartTime, writeRun } from "./run-result.ts"
import { resolveSubject, type SubjectInput } from "./run-subject.ts"
import { reviewedFiles } from "./walk.ts"

export type ValidateOptions =
  | { readonly subject: SubjectInput; readonly findings?: FindingsInput }
  | { readonly subject?: undefined; readonly findings: FindingsInput }

interface ValidateResult {
  readonly findings: number
}

export interface SaveOptions {
  readonly subject: SubjectInput
  readonly findings: FindingsInput
  readonly historyFolder: string
  readonly startTime?: string
  readonly tool: Tool
}

interface SaveResult {
  readonly resultFile: string
  readonly successful: boolean
  readonly findings: number
}

const checkedFindings = Effect.fn("checkedFindings")(function* (options: ValidateOptions) {
  if (options.subject === undefined) return (yield* orInvalid(yield* loadFindings(options.findings, "paths"))).findings

  if (options.findings === undefined) {
    yield* orInvalid(yield* resolveSubject(options.subject))

    return []
  }

  return (yield* prepareRun(options.subject, options.findings)).subject.findings
})

export const validateRun = Effect.fn("validateRun")(function* (options: ValidateOptions) {
  return { findings: (yield* checkedFindings(options)).length } satisfies ValidateResult
}) satisfies (options: ValidateOptions) => Effect.Effect<ValidateResult, RecordError, FileStore | InputFiles>

export const saveRun = Effect.fn("saveRun")(function* (options: SaveOptions) {
  const historyFolder = yield* checkedHistoryFolder(options.historyFolder)
  const now = yield* DateTime.now
  const endTime = DateTime.formatIso(now)
  const startTime = options.startTime ?? endTime
  const started = yield* checkedStartTime(startTime, now)
  const prepared = yield* prepareRun(options.subject, options.findings)

  const run = yield* orInvalid(
    Result.mapError(
      assemble({
        ...prepared,
        tool: options.tool,
        startTime,
        endTime,
        guidBytes: yield* (yield* Entropy).bytes(guidBytesFor(prepared.subject.findings.length)),
        files: prepared.subject.kind === "paths" ? yield* reviewedFiles(prepared.subject.targets, historyFolder) : []
      }),
      (problems) => problems.map((problem) => runProblemMessage(problem))
    )
  )

  const file = yield* writeRun(historyFolder, started, run)

  return { resultFile: file, successful: run.successful, findings: run.findings.length } satisfies SaveResult
}) satisfies (options: SaveOptions) => Effect.Effect<SaveResult, RecordError, FileStore | InputFiles | Entropy>
