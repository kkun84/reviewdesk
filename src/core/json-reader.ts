import { Array as Arr, Predicate, Result } from "effect"

export type JsonObject = Readonly<Record<string, unknown>>

export type Read<A> = Result.Result<A, string>

export const fail = (path: string, expected: string): Read<never> => Result.fail(`${path}: ${expected}`)

const mismatch = (value: unknown, path: string, expected: string, otherwise = `${expected}ではありません`): Read<never> =>
  fail(path, value === undefined ? `この項目がありません(${expected}が要ります)` : otherwise)

const accept = <A>(valid: boolean, value: A, path: string, expected: string): Read<A> =>
  valid ? Result.succeed(value) : fail(path, expected)

export const parseJson = (text: string, path: string): Read<unknown> =>
  Result.try({ try: (): unknown => JSON.parse(text), catch: (error) => `${path}: JSONとして読めません(${String(error)})` })

export const isObject: (value: unknown) => value is JsonObject = Predicate.isReadonlyObject

export const object = (value: unknown, path: string): Read<JsonObject> =>
  isObject(value) ? Result.succeed(value) : mismatch(value, path, "オブジェクト")

export const onlyKeys = (json: JsonObject, allowed: ReadonlyArray<string>, path: string): Read<void> => {
  const unexpected = Object.keys(json).filter((key) => !allowed.includes(key))

  return unexpected.length === 0 ? Result.void : fail(path, `知らない項目があります(${unexpected.join("、")})`)
}

export const array = (value: unknown, path: string): Read<ReadonlyArray<unknown>> =>
  Array.isArray(value) ? Result.succeed(value) : mismatch(value, path, "配列")

export const string = (value: unknown, path: string): Read<string> =>
  Predicate.isString(value) ? Result.succeed(value) : mismatch(value, path, "文字列")

export const nonEmptyString = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (text) => accept(text !== "", text, path, "空の文字列です"))

const UTC_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u

export const UTC_DATE_TIME_EXPECTED = "UTCの日時(2026-12-13T07:35:03.000Zの形)ではありません"

const SECONDS_END = "0000-00-00T00:00:00".length

export const isUtcDateTime = (text: string): boolean => {
  const time = UTC_DATE_TIME.test(text) ? Date.parse(text) : Number.NaN

  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text.slice(0, SECONDS_END))
}

export const utcDateTime = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (text) => accept(isUtcDateTime(text), text, path, UTC_DATE_TIME_EXPECTED))

export const boolean = (value: unknown, path: string): Read<boolean> =>
  Predicate.isBoolean(value) ? Result.succeed(value) : mismatch(value, path, "真偽値")

const isInteger = (value: unknown, minimum: number): value is number =>
  Predicate.isNumber(value) && Number.isInteger(value) && value >= minimum

export const positiveInteger = (value: unknown, path: string): Read<number> =>
  isInteger(value, 1) ? Result.succeed(value) : mismatch(value, path, "1以上の整数")

export const index = (value: unknown, path: string): Read<number> =>
  isInteger(value, 0) ? Result.succeed(value) : mismatch(value, path, "0以上の整数")

export const optional = <A>(value: unknown, read: (value: unknown) => Read<A>): Read<A | undefined> =>
  value === undefined ? Result.succeed(value) : read(value)

export const oneOf = <const A extends string>(value: unknown, choices: ReadonlyArray<A>, path: string): Read<A> => {
  const isChoice = (candidate: unknown): candidate is A => choices.some((choice) => choice === candidate)

  const expected = choices.length === 1 ? `${choices.join("")}ではありません` : `${choices.join("、")}のどれでもありません`

  return isChoice(value) ? Result.succeed(value) : mismatch(value, path, choices.join("か"), expected)
}

const each = <A>(values: ReadonlyArray<unknown>, read: (value: unknown, at: number) => Read<A>): Read<ReadonlyArray<A>> => {
  const out: Array<A> = []

  for (let at = 0; at < values.length; at += 1) {
    const item = read(values[at], at)

    if (Result.isFailure(item)) return Result.fail(item.failure)

    out.push(item.success)
  }

  return Result.succeed(out)
}

export const arrayOf = <A>(value: unknown, path: string, read: (value: unknown, path: string) => Read<A>): Read<ReadonlyArray<A>> =>
  Result.flatMap(array(value, path), (items) => each(items, (item, at) => read(item, `${path}[${at}]`)))

export const bothSides = <A>(before: Read<A>, after: Read<A>): Result.Result<{ before: A; after: A }, ReadonlyArray<string>> =>
  Result.isSuccess(before) && Result.isSuccess(after)
    ? Result.succeed({ before: before.success, after: after.success })
    : Result.fail(Arr.getFailures([before, after]))
