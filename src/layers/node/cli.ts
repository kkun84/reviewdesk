import type { UseCaseId } from "../../core/use-cases.ts"
import { parse, type Parsed } from "./cli-args.ts"
import { usage, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
import { findings, reply, table, type ResultOutput } from "./result-commands.ts"
import { reviewBoard, type ReviewBoardOutput } from "./review-board.ts"
import { begin, check, finish, type RunOutput } from "./run-commands.ts"

type CliOutput = RunOutput | ReviewBoardOutput | ResultOutput

export const CLI_USE_CASES = {
  begin: "review.run",
  check: "review.run",
  finish: "review.run",
  findings: "findings.list",
  table: "findings.export-table",
  reply: "finding.respond",
  "review-board": "review.post-review-board"
} as const satisfies Readonly<Record<string, UseCaseId>>

type CliCommand = keyof typeof CLI_USE_CASES

interface Invocation {
  readonly parsed: Parsed
  readonly layer: ReturnType<typeof nodeFileStoreLayer>
  readonly cwd: string
  readonly version: string
}

const RUN_COMMAND: Readonly<Record<CliCommand, (invocation: Invocation) => Promise<CliResult<CliOutput>>>> = {
  begin: ({ parsed, layer, version, cwd }) => begin(parsed, layer, version, cwd),
  check: ({ parsed, layer, cwd }) => check(parsed, layer, cwd),
  finish: ({ parsed, layer, cwd }) => finish(parsed, layer, cwd),
  findings: ({ parsed, layer, cwd }) => findings(parsed.positionals, layer, cwd),
  table: ({ parsed, layer, cwd }) => table(parsed, layer, cwd),
  reply: ({ parsed, layer, cwd }) => reply(parsed, layer, cwd),
  "review-board": ({ parsed, layer, cwd }) =>
    reviewBoard(parsed.values.server, parsed.values["review-request"], parsed.positionals, layer, cwd)
}

const isCliCommand = (command: string | undefined): command is CliCommand => command !== undefined && Object.hasOwn(CLI_USE_CASES, command)

export const main = (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> => {
  const [command, ...rest] = argv
  let parsed: Parsed

  try {
    parsed = parse(rest)
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error))
  }

  if (!isCliCommand(command)) return usage(`知らないコマンドです: ${command ?? "(なし)"}`)

  return RUN_COMMAND[command]({ parsed, layer: nodeFileStoreLayer(cwd), cwd, version })
}
