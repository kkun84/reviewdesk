import { Result, type Layer } from "effect"
import type { DiffFolders } from "../../core/diff-spec.ts"
import type { Entropy, FileStore, InputFiles } from "../../services/ports.ts"
import {
  saveRun,
  validateRun,
  type SaveOptions,
  type SaveResult,
  type ValidateOptions,
  type ValidateResult
} from "../../services/record-run.ts"
import type { FindingsInput } from "../../services/run-findings.ts"
import type { SubjectInput } from "../../services/run-subject.ts"
import { DEFAULT_HISTORY_FOLDER } from "../../services/settings.ts"
import { valueOf, valuesOf, type CliOption, type CliOptions } from "./cli-args.ts"
import { inputPath, workspacePath } from "./cli-paths.ts"
import { run, usage, type CliResult } from "./cli-result.ts"

export type RunOutput = { readonly ok: true } & (ValidateResult | SaveResult)

const DIFF_OPTIONS = ["diff", "changes", "before-dir", "after-dir"] as const

export const VALIDATE_OPTIONS: ReadonlyArray<CliOption> = ["target", ...DIFF_OPTIONS, "findings", "unfinished-criterion"]

export const SAVE_OPTIONS: ReadonlyArray<CliOption> = [...VALIDATE_OPTIONS, "history", "start-time"]

const NO_SUBJECT = "レビューの対象を、--targetか、--diffと--changesの組で指定してください"

const NO_FINDINGS = "--findingsか--unfinished-criterionを1つ以上指定してください"

const extractedFolders = (options: CliOptions, cwd: string): Partial<DiffFolders> => {
  const before = valueOf(options, "before-dir")
  const after = valueOf(options, "after-dir")

  return {
    ...(before === undefined ? {} : { before: inputPath(cwd, before) }),
    ...(after === undefined ? {} : { after: inputPath(cwd, after) })
  }
}

const readSubject = (options: CliOptions, cwd: string): Result.Result<SubjectInput | undefined, string> => {
  const targets = valuesOf(options, "target")

  if (!DIFF_OPTIONS.some((option) => options.has(option))) {
    return Result.succeed(
      targets.length === 0 ? undefined : { kind: "paths", targets: targets.map((target) => workspacePath(cwd, target)) }
    )
  }

  if (targets.length > 0) {
    return Result.fail("--targetと、差分のオプション(--diff、--changes、--before-dir、--after-dir)は同時に指定できません")
  }

  const diff = valueOf(options, "diff")
  const changes = valueOf(options, "changes")

  return diff === undefined || changes === undefined
    ? Result.fail("差分のレビューでは、--diffと--changesの両方を指定してください")
    : Result.succeed({
        kind: "diff",
        diffFile: inputPath(cwd, diff),
        changesFile: inputPath(cwd, changes),
        extracted: extractedFolders(options, cwd)
      })
}

const readFindings = (options: CliOptions, cwd: string): FindingsInput | undefined => {
  const files = valuesOf(options, "findings").map((file) => inputPath(cwd, file))
  const unfinishedCriteria = valuesOf(options, "unfinished-criterion").map((file) => inputPath(cwd, file))

  return files.length === 0 && unfinishedCriteria.length === 0 ? undefined : { files, unfinishedCriteria }
}

const validateOptions = (options: CliOptions, cwd: string): Result.Result<ValidateOptions, string> =>
  Result.flatMap(readSubject(options, cwd), (subject): Result.Result<ValidateOptions, string> => {
    const findings = readFindings(options, cwd)

    if (subject !== undefined) return Result.succeed({ subject, ...(findings === undefined ? {} : { findings }) })

    return findings === undefined
      ? Result.fail("検証する物を、--findings、--target、--diffと--changesの組のどれかで指定してください")
      : Result.succeed({ findings })
  })

const saveOptions = (options: CliOptions, cwd: string, version: string): Result.Result<SaveOptions, string> =>
  Result.flatMap(readSubject(options, cwd), (subject): Result.Result<SaveOptions, string> => {
    const findings = readFindings(options, cwd)
    const history = valueOf(options, "history")
    const startTime = valueOf(options, "start-time")

    if (subject === undefined) return Result.fail(NO_SUBJECT)

    if (findings === undefined) return Result.fail(NO_FINDINGS)

    return Result.succeed({
      subject,
      findings,
      historyFolder: history === undefined ? DEFAULT_HISTORY_FOLDER : workspacePath(cwd, history),
      ...(startTime === undefined ? {} : { startTime }),
      tool: { name: "reviewdesk", version }
    })
  })

export const validate = (options: CliOptions, layer: Layer.Layer<FileStore | InputFiles>, cwd: string): Promise<CliResult<RunOutput>> => {
  const request = validateOptions(options, cwd)

  return Result.isSuccess(request)
    ? run(validateRun(request.success), layer, (result) => ({ ok: true, ...result }))
    : usage(request.failure)
}

export const save = (
  options: CliOptions,
  layer: Layer.Layer<FileStore | InputFiles | Entropy>,
  cwd: string,
  version: string
): Promise<CliResult<RunOutput>> => {
  const request = saveOptions(options, cwd, version)

  return Result.isSuccess(request) ? run(saveRun(request.success), layer, (result) => ({ ok: true, ...result })) : usage(request.failure)
}
