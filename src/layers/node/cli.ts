import { Result } from "effect"
import type { UseCaseId } from "../../core/use-cases.ts"
import { parseOptions, type CliOption, type CliOptions } from "./cli-args.ts"
import { usage, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
import { locateOptions } from "./locate-path.ts"
import { findings, FINDINGS_OPTIONS, reply, REPLY_OPTIONS, type ResultOutput } from "./result-commands.ts"
import { reviewBoard, REVIEW_BOARD_OPTIONS, type ReviewBoardOutput } from "./review-board.ts"
import { save, SAVE_OPTIONS, validate, VALIDATE_OPTIONS, type RunOutput } from "./run-commands.ts"

type CliOutput = RunOutput | ReviewBoardOutput | ResultOutput

export const CLI_USE_CASES = {
  validate: "review.run",
  save: "review.run",
  findings: "findings.list",
  reply: "finding.respond",
  "review-board": "review.post-review-board"
} as const satisfies Readonly<Record<string, UseCaseId>>

type CliCommand = keyof typeof CLI_USE_CASES

interface Invocation {
  readonly options: CliOptions
  readonly layer: ReturnType<typeof nodeFileStoreLayer>
  readonly cwd: string
  readonly version: string
}

interface Command {
  readonly options: ReadonlyArray<CliOption>
  readonly run: (invocation: Invocation) => Promise<CliResult<CliOutput>>
}

const COMMANDS: Readonly<Record<CliCommand, Command>> = {
  validate: { options: VALIDATE_OPTIONS, run: ({ options, layer }) => validate(options, layer) },
  save: { options: SAVE_OPTIONS, run: ({ options, layer, version }) => save(options, layer, version) },
  findings: { options: FINDINGS_OPTIONS, run: ({ options, layer }) => findings(options, layer) },
  reply: { options: REPLY_OPTIONS, run: ({ options, layer, cwd }) => reply(options, layer, cwd) },
  "review-board": { options: REVIEW_BOARD_OPTIONS, run: ({ options, layer }) => reviewBoard(options, layer) }
}

const isCliCommand = (name: string): name is CliCommand => Object.hasOwn(CLI_USE_CASES, name)

export const main = async (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> => {
  const [name = "", ...args] = argv

  if (!isCliCommand(name)) return usage(name === "" ? "サブコマンドを指定してください" : `不明なサブコマンドです(${name})`)

  const command = COMMANDS[name]
  const options = parseOptions(args, command.options)

  return Result.isSuccess(options)
    ? command.run({ options: await locateOptions(options.success, cwd), layer: nodeFileStoreLayer(cwd), cwd, version })
    : usage(options.failure)
}
