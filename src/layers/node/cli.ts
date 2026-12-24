import { Effect } from "effect"
import type { UseCaseId } from "../../core/use-cases.ts"
import type { CliOption } from "./cli-args.ts"
import { InvalidArguments, type Workspace } from "./cli-command.ts"
import { runCommand, type CliResult } from "./cli-result.ts"
import { nodeFileStoreLayer } from "./file-store.ts"
import { findings, reply } from "./result-commands.ts"
import { save, validate } from "./run-commands.ts"

export const CLI_USE_CASES = {
  validate: "review.run",
  save: "review.run",
  findings: "findings.list",
  reply: "finding.respond"
} as const satisfies Readonly<Record<string, UseCaseId>>

export type CliCommand = keyof typeof CLI_USE_CASES

export const COMMANDS = { validate, save, findings, reply } satisfies Readonly<
  Record<CliCommand, { readonly options: ReadonlyArray<CliOption> }>
>

type CommandEffect = ReturnType<(typeof COMMANDS)[CliCommand]["run"]>

type CliOutput = Effect.Success<CommandEffect>

const isCliCommand = (name: string): name is CliCommand => Object.hasOwn(COMMANDS, name)

const commandOf = (
  [name = "", ...args]: ReadonlyArray<string>,
  workspace: Workspace
): Effect.Effect<CliOutput, Effect.Error<CommandEffect>, Effect.Services<CommandEffect>> =>
  isCliCommand(name)
    ? COMMANDS[name].run(args, workspace)
    : Effect.fail(new InvalidArguments({ detail: name === "" ? "サブコマンドを指定してください" : `不明なサブコマンドです(${name})` }))

export const main = (argv: ReadonlyArray<string>, cwd: string, version: string): Promise<CliResult<CliOutput>> =>
  runCommand(commandOf(argv, { cwd, version }), nodeFileStoreLayer(cwd))
