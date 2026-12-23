import { Result, type Layer } from "effect"
import { actionOfState, FINDING_STATES, type FindingState } from "../../core/finding-response.ts"
import type { FindingView } from "../../core/replies.ts"
import { replyJson } from "../../core/review-run.ts"
import type { Entropy, FileStore } from "../../services/ports.ts"
import { listFindings, replyToFinding, type Replied, type ReplyRequest } from "../../services/result-file.ts"
import { valueOf, type CliOption, type CliOptions } from "./cli-args.ts"
import { workspacePath } from "./cli-paths.ts"
import { run, usage, type CliResult } from "./cli-result.ts"
import { withResultLock } from "./result-lock.ts"

export const FINDINGS_OPTIONS: ReadonlyArray<CliOption> = ["result"]

export const REPLY_OPTIONS: ReadonlyArray<CliOption> = ["result", "finding", "author", "state", "message"]

type ReplyJson = ReturnType<typeof replyJson>

type FindingOutput = Omit<FindingView, "replies"> & { readonly replies: ReadonlyArray<ReplyJson> }

export type ResultOutput =
  | { readonly ok: true; readonly resultFile: string; readonly open: number; readonly findings: ReadonlyArray<FindingOutput> }
  | ({ readonly ok: true; readonly resultFile: string; readonly reply: ReplyJson } & Omit<Replied, "reply">)

const findingOutput = (view: FindingView): FindingOutput => ({ ...view, replies: view.replies.map((item) => replyJson(item)) })

const isState = (value: string): value is FindingState => FINDING_STATES.some((state) => state === value)

const NO_RESULT = "--resultで結果ファイルを指定してください"

export const findings = (options: CliOptions, layer: Layer.Layer<FileStore>, cwd: string): Promise<CliResult<ResultOutput>> => {
  const result = valueOf(options, "result")

  if (result === undefined) return usage(NO_RESULT)

  const resultFile = workspacePath(cwd, result)

  return run(listFindings(resultFile), layer, ({ open, findings: views }) => ({
    ok: true,
    resultFile,
    open,
    findings: views.map((view) => findingOutput(view))
  }))
}

const readReply = (options: CliOptions, cwd: string): Result.Result<ReplyRequest, string> => {
  const result = valueOf(options, "result")
  const guid = valueOf(options, "finding")
  const author = valueOf(options, "author")
  const state = valueOf(options, "state")
  const text = valueOf(options, "message")

  if (result === undefined) return Result.fail(NO_RESULT)

  if (guid === undefined) return Result.fail("--findingで返信する指摘のguidを指定してください")

  if (author === undefined) return Result.fail("--authorでエージェントの名前を指定してください")

  if (state !== undefined && !isState(state)) return Result.fail(`--stateはopenかcompletedのどちらかです(${state})`)

  if (text === undefined) return Result.fail("--messageで返信の文を指定してください")

  return Result.succeed({
    resultFile: workspacePath(cwd, result),
    guid,
    author: { name: author, kind: "agent" },
    action: actionOfState(state),
    text
  })
}

export const reply = (options: CliOptions, layer: Layer.Layer<FileStore | Entropy>, cwd: string): Promise<CliResult<ResultOutput>> => {
  const request = readReply(options, cwd)

  if (Result.isFailure(request)) return usage(request.failure)

  const { resultFile } = request.success

  return run(
    withResultLock(cwd, resultFile, (realFile) => replyToFinding({ ...request.success, resultFile: realFile })),
    layer,
    (replied) => ({
      ok: true,
      resultFile,
      open: replied.open,
      guid: replied.guid,
      reply: replyJson(replied.reply)
    })
  )
}
