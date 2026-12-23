import { Result } from "effect"

const MULTIPLE_OPTIONS = ["target", "findings", "unfinished-criterion"] as const

const SINGLE_OPTIONS = [
  "diff",
  "changes",
  "before-dir",
  "after-dir",
  "history",
  "start-time",
  "result",
  "finding",
  "author",
  "state",
  "message",
  "server",
  "review-request"
] as const

type MultipleOption = (typeof MULTIPLE_OPTIONS)[number]

type SingleOption = (typeof SINGLE_OPTIONS)[number]

export type CliOption = MultipleOption | SingleOption

export type CliOptions = ReadonlyMap<CliOption, ReadonlyArray<string>>

export const CLI_OPTIONS: ReadonlyArray<CliOption> = [...MULTIPLE_OPTIONS, ...SINGLE_OPTIONS]

const isMultiple = (option: CliOption): boolean => MULTIPLE_OPTIONS.some((multiple) => multiple === option)

const optionNamed = (name: string, allowed: ReadonlyArray<CliOption>): CliOption | undefined =>
  allowed.find((option) => name === `--${option}`)

interface Token {
  readonly option: CliOption
  readonly value: string
  readonly length: 1 | 2
}

const readToken = (args: ReadonlyArray<string>, at: number, allowed: ReadonlyArray<CliOption>): Result.Result<Token, string> => {
  const arg = args[at] ?? ""

  if (!arg.startsWith("--")) return Result.fail(`位置引数は使えません。値の前にオプションの名前を書いてください(${arg})`)

  const equals = arg.indexOf("=")
  const name = equals === -1 ? arg : arg.slice(0, equals)
  const option = optionNamed(name, allowed)

  if (option === undefined) return Result.fail(`このサブコマンドに無いオプションです(${name})`)

  if (equals !== -1) return Result.succeed({ option, value: arg.slice(equals + 1), length: 1 })

  const value = args[at + 1]

  return value === undefined || optionNamed(value, allowed) !== undefined
    ? Result.fail(`${name}の値がありません`)
    : Result.succeed({ option, value, length: 2 })
}

export const parseOptions = (args: ReadonlyArray<string>, allowed: ReadonlyArray<CliOption>): Result.Result<CliOptions, string> => {
  const options = new Map<CliOption, ReadonlyArray<string>>()
  let at = 0

  while (at < args.length) {
    const token = readToken(args, at, allowed)

    if (Result.isFailure(token)) return Result.fail(token.failure)

    const { option, value, length } = token.success
    const earlier = options.get(option) ?? []

    if (value === "" && option !== "message") return Result.fail(`--${option}の値が空です`)

    if (earlier.length > 0 && !isMultiple(option)) return Result.fail(`--${option}は1回だけ指定できます`)

    options.set(option, [...earlier, value])
    at += length
  }

  return Result.succeed(options)
}

export const valuesOf = (options: CliOptions, option: MultipleOption): ReadonlyArray<string> => options.get(option) ?? []

export const valueOf = (options: CliOptions, option: SingleOption): string | undefined => options.get(option)?.[0]
