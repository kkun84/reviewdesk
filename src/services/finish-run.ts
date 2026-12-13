import { DateTime, Effect, Result } from "effect"
import { assemble, GUID_BYTES } from "../core/assemble.ts"
import { joinPath } from "../core/paths.ts"
import { renderSarif, resultFile } from "../core/review-run.ts"
import { decodeText } from "../core/text.ts"
import { InvalidFindings, InvalidManifest, MissingFindings, UnknownFindingsFile, type CheckError, type FinishError } from "./errors.ts"
import { Entropy, FileStore } from "./ports.ts"
import { parseCriterionFile } from "./read-criteria.ts"
import { inspectRun } from "./inspect-run.ts"
import { readManifest } from "./run-state.ts"

interface CheckOptions {
  readonly workDirectory: string
  readonly findings: string | undefined
}

export interface CheckResult {
  readonly findings: number
}

export const checkRun = Effect.fn("checkRun")(function* (options: CheckOptions) {
  const { workDirectory, findings } = options
  const manifest = yield* readManifest(workDirectory)
  const criteria = manifest.criteria.filter((criterion) => criterion.findings === findings)

  if (findings !== undefined && criteria.length === 0) {
    return yield* new UnknownFindingsFile({ workDirectory, findings })
  }

  const inspection = yield* inspectRun(workDirectory, manifest, criteria)
  const missing = criteria.filter((criterion) => inspection.missing.includes(criterion.id))
  const errors = [...missing.map((criterion) => `${criterion.findings}: ありません`), ...(inspection.ok ? [] : inspection.errors)]

  if (errors.length > 0) {
    return yield* new InvalidFindings({ errors, missing: [] })
  }

  return { findings: inspection.ok ? inspection.findings.length : 0 } satisfies CheckResult
}) satisfies (options: CheckOptions) => Effect.Effect<CheckResult, CheckError, FileStore>

export interface FinishOptions {
  readonly workDirectory: string
  readonly partial: boolean
}

export interface FinishResult {
  readonly resultFile: string
  readonly successful: boolean
  readonly findings: number
  readonly missing: ReadonlyArray<string>
}

export const finishRun = Effect.fn("finishRun")(function* (options: FinishOptions) {
  const store = yield* FileStore
  const { workDirectory } = options
  const manifest = yield* readManifest(workDirectory)
  const inspection = yield* inspectRun(workDirectory, manifest, manifest.criteria)

  if (!inspection.ok) {
    return yield* new InvalidFindings({ errors: inspection.errors, missing: options.partial ? [] : inspection.missing })
  }

  const { subject, findings, missing, plan, loaded } = inspection

  if (missing.length > 0 && !options.partial) {
    return yield* new MissingFindings({ criteria: missing })
  }

  const criteria = yield* Effect.forEach(manifest.criteria, (criterion) =>
    store.read(joinPath(workDirectory, criterion.snapshot)).pipe(
      Effect.flatMap((bytes) =>
        Result.match(parseCriterionFile(decodeText(bytes), criterion.snapshot), {
          onSuccess: ({ document }) => Effect.succeed({ id: criterion.id, shortDescription: criterion.shortDescription, document }),
          onFailure: (reasons) => Effect.fail(new InvalidManifest({ workDirectory, detail: reasons.join("\n") }))
        })
      )
    )
  )

  const endTime = DateTime.formatIso(yield* DateTime.now)
  const guidBytes = yield* (yield* Entropy).bytes(GUID_BYTES * findings.length)
  const run = assemble({ manifest, criteria, subject, plan, loaded, findings, guidBytes, endTime, missing })

  const file = resultFile(manifest.historyFolder, manifest.runId)
  const temporary = `${file}.tmp`
  yield* store.write(temporary, new TextEncoder().encode(renderSarif(run)))
  yield* store.rename(temporary, file)
  yield* store.remove(workDirectory)

  return { resultFile: file, successful: run.successful, findings: findings.length, missing } satisfies FinishResult
}) satisfies (options: FinishOptions) => Effect.Effect<FinishResult, FinishError, FileStore | Entropy>
