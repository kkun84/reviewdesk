import { Effect, Result } from "effect"
import { actionOfState, FINDING_STATES, type FindingState } from "../../core/finding-response.ts"
import type { FindingView } from "../../core/replies.ts"
import { replyJson } from "../../core/review-run.ts"
import { listFindings } from "../../services/finding-list.ts"
import { replyToFinding, type ReplyRequest } from "../../services/result-file.ts"
import { valueOf, type CliOptions } from "./cli-args.ts"
import { defineCommand, orInvalidArguments } from "./cli-command.ts"
import { EMPTY_MESSAGE } from "./cli-result.ts"
import { withResultLock } from "./result-lock.ts"

const findingOutput = (view: FindingView) => ({ ...view, replies: view.replies.map((item) => replyJson(item)) })

const isState = (value: string): value is FindingState => FINDING_STATES.some((state) => state === value)

const NO_RESULT = "--resultで結果ファイルを指定してください"

export const findings = defineCommand(
  ["result"],
  Effect.fn("findings")(function* (options) {
    const resultFile = yield* orInvalidArguments(Result.fromNullishOr(valueOf(options, "result"), () => NO_RESULT))
    const { open, findings: views } = yield* listFindings(resultFile)

    return { ok: true as const, resultFile, open, findings: views.map((view) => findingOutput(view)) }
  })
)

const readReply = (options: CliOptions): Result.Result<ReplyRequest, string> => {
  const resultFile = valueOf(options, "result")
  const guid = valueOf(options, "finding")
  const author = valueOf(options, "author")
  const state = valueOf(options, "state")
  const text = valueOf(options, "message")

  if (resultFile === undefined) return Result.fail(NO_RESULT)

  if (guid === undefined) return Result.fail("--findingで返信する指摘のguidを指定してください")

  if (author === undefined) return Result.fail("--authorでエージェントの名前を指定してください")

  if (state !== undefined && !isState(state)) return Result.fail(`--stateはopenかcompletedのどちらかです(${state})`)

  if (text === undefined) return Result.fail("--messageで返信の文を指定してください")

  if (text.trim() === "") return Result.fail(EMPTY_MESSAGE)

  return Result.succeed({
    resultFile,
    guid,
    author: { name: author, kind: "agent" },
    action: actionOfState(state),
    text
  })
}

export const reply = defineCommand(
  ["result", "finding", "author", "state", "message"],
  Effect.fn("reply")(function* (options, { cwd }) {
    const request = yield* orInvalidArguments(readReply(options))
    const { resultFile } = request
    const replied = yield* withResultLock(cwd, resultFile, (realFile) => replyToFinding({ ...request, resultFile: realFile }))

    return { ok: true as const, resultFile, open: replied.open, guid: replied.guid, reply: replyJson(replied.reply) }
  })
)
