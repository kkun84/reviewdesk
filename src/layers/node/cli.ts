import { parse, type Parsed } from "./cli-args.ts"
import { usage, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
import { findings, reply, table, type ResultOutput } from "./result-commands.ts"
import { reviewBoard, type ReviewBoardOutput } from "./review-board.ts"
import { begin, check, finish, type RunOutput } from "./run-commands.ts"

type CliOutput = RunOutput | ReviewBoardOutput | ResultOutput

export const main = (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> => {
  const [command, ...rest] = argv
  let parsed: Parsed

  try {
    parsed = parse(rest)
  } catch (error) {
    return usage(error instanceof Error ? error.message : String(error))
  }

  const layer = nodeFileStoreLayer(cwd)

  if (command === "begin") {
    return begin(parsed, layer, version, cwd)
  }

  if (command === "check") {
    return check(parsed, layer, cwd)
  }

  if (command === "findings") {
    return findings(parsed.positionals, layer, cwd)
  }

  if (command === "table") {
    return table(parsed, layer, cwd)
  }

  if (command === "reply") {
    return reply(parsed, layer, cwd)
  }

  if (command === "review-board") {
    return reviewBoard(parsed.values.server, parsed.values["review-request"], parsed.positionals, layer, cwd)
  }

  return command === "finish" ? finish(parsed, layer, cwd) : usage(`知らないコマンドです: ${command ?? "(なし)"}`)
}
