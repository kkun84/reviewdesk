import { Array as Arr, Effect, Result } from "effect"
import type { AssembleCriterion } from "../core/assemble.ts"
import { combineFindings, parseFindingsFile, type CriterionInput, type FindingDraft, type ParsedFindingsFile } from "../core/findings.ts"
import { extractCriterion } from "../core/front-matter.ts"
import type { ReviewKind } from "../core/review-run.ts"
import { InputFiles } from "./ports.ts"
import { readInputText, type Checked } from "./run-text.ts"

export interface FindingsInput {
  readonly files: ReadonlyArray<string>
  readonly unfinishedCriteria: ReadonlyArray<string>
}

interface LoadedFindings {
  readonly findings: ReadonlyArray<FindingDraft>
  readonly criteria?: ReadonlyArray<AssembleCriterion>
}

const readFindingsFile = Effect.fn("readFindingsFile")(function* (file: string, kind: ReviewKind) {
  const text = yield* readInputText(file, "指摘ファイル")

  return Result.isSuccess(text) ? parseFindingsFile(text.success, file, kind) : Result.fail([text.failure])
})

const identifyCriterion = Effect.fn("identifyCriterion")(function* (file: ParsedFindingsFile) {
  if (file.criterion === undefined) return file

  return { ...file, criterion: { ...file.criterion, file: yield* (yield* InputFiles).identify(file.criterion.file) } }
})

const loadCriterion = Effect.fn("loadCriterion")(function* ({ file, title, completed }: CriterionInput) {
  const text = yield* readInputText(file, "観点ファイル")

  return Result.map(text, (markdown): AssembleCriterion => ({ ...extractCriterion(file, markdown, title), completed }))
})

const collected = <A, E>(reads: ReadonlyArray<Result.Result<A, E>>): Result.Result<ReadonlyArray<A>, ReadonlyArray<E>> => {
  const [values, errors] = Arr.separate(reads)

  return errors.length > 0 ? Result.fail(errors) : Result.succeed(values)
}

export const loadFindings = Effect.fn("loadFindings")(function* ({ files: given, unfinishedCriteria }: FindingsInput, kind: ReviewKind) {
  const parsed = collected(yield* Effect.forEach(given, (file) => readFindingsFile(file, kind)))

  if (Result.isFailure(parsed)) return Result.fail(parsed.failure.flat())

  const { identify } = yield* InputFiles
  const files = yield* Effect.forEach(parsed.success, (file) => identifyCriterion(file))
  const combined = combineFindings(files, yield* Effect.forEach(unfinishedCriteria, (file) => identify(file)))

  if (Result.isFailure(combined)) return Result.fail(combined.failure)

  const { findings } = combined.success

  if (combined.success.kind === "unruled") return Result.succeed<LoadedFindings>({ findings })

  const criteria = collected(yield* Effect.forEach(combined.success.criteria, (criterion) => loadCriterion(criterion)))

  return Result.map(criteria, (loaded): LoadedFindings => ({ findings, criteria: loaded })) satisfies Checked<LoadedFindings>
})
