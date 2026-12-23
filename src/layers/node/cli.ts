import { Result } from "effect"
import type { UseCaseId } from "../../core/use-cases.ts"
import { parseOptions, type CliOption, type CliOptions } from "./cli-args.ts"
import { usage, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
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
  validate: { options: VALIDATE_OPTIONS, run: ({ options, layer, cwd }) => validate(options, layer, cwd) },
  save: { options: SAVE_OPTIONS, run: ({ options, layer, cwd, version }) => save(options, layer, cwd, version) },
  findings: { options: FINDINGS_OPTIONS, run: ({ options, layer, cwd }) => findings(options, layer, cwd) },
  reply: { options: REPLY_OPTIONS, run: ({ options, layer, cwd }) => reply(options, layer, cwd) },
  "review-board": { options: REVIEW_BOARD_OPTIONS, run: ({ options, layer, cwd }) => reviewBoard(options, layer, cwd) }
}

const isCliCommand = (name: string): name is CliCommand => Object.hasOwn(CLI_USE_CASES, name)

export const main = (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> => {
  const [name = "", ...args] = argv

  if (!isCliCommand(name)) return usage(name === "" ? "サブコマンドを指定してください" : `不明なサブコマンドです(${name})`)

  const command = COMMANDS[name]
  const options = parseOptions(args, command.options)

  return Result.isSuccess(options)
    ? command.run({ options: options.success, layer: nodeFileStoreLayer(cwd), cwd, version })
    : usage(options.failure)
}
