import { Result } from "effect"
import { assert, describe, expect, it } from "vitest"
import {
  array,
  arrayOf,
  boolean,
  index,
  nonEmptyString,
  object,
  oneOf,
  optional,
  parseJson,
  positiveInteger,
  string,
  utcDateTime,
  type Read
} from "./json-reader.ts"

const failure = (read: Read<unknown>): string | undefined => (Result.isFailure(read) ? read.failure : undefined)

describe("json-reader", () => {
  it("場所の分かるエラーを値で返す", () => {
    expect(failure(parseJson("{", "f"))).toMatch(/^f: JSONとして読めません/u)
    expect(failure(object([], "a"))).toBe("a: オブジェクトではありません")
    expect(failure(object(null, "a"))).toBe("a: オブジェクトではありません")
    expect(failure(array({}, "a"))).toBe("a: 配列ではありません")
    expect(failure(string(1, "a"))).toBe("a: 文字列ではありません")
    expect(failure(nonEmptyString("", "a"))).toBe("a: 空の文字列です")
    expect(failure(nonEmptyString(1, "a"))).toBe("a: 文字列ではありません")
    expect(failure(boolean("true", "a"))).toBe("a: 真偽値ではありません")
    expect(failure(positiveInteger(0, "a"))).toBe("a: 1以上の整数ではありません")
    expect(failure(positiveInteger(1.5, "a"))).toBe("a: 1以上の整数ではありません")
    expect(failure(index(-1, "a"))).toBe("a: 0以上の整数ではありません")
    expect(failure(index("0", "a"))).toBe("a: 0以上の整数ではありません")
    expect(failure(oneOf("x", ["a", "b"], "k"))).toBe("k: a、bのどれでもありません")
    expect(failure(oneOf("x", ["a"], "k"))).toBe("k: aではありません")
  })

  it("書き忘れた項目は、形の誤りと区別して、要る値を示す", () => {
    const missing = [
      object(undefined, "a"),
      array(undefined, "a"),
      nonEmptyString(undefined, "a"),
      boolean(undefined, "a"),
      positiveInteger(undefined, "a"),
      index(undefined, "a"),
      oneOf(undefined, ["x", "y"], "a")
    ]

    expect(missing.map((read) => failure(read))).toStrictEqual([
      "a: この項目がありません(オブジェクトが要ります)",
      "a: この項目がありません(配列が要ります)",
      "a: この項目がありません(文字列が要ります)",
      "a: この項目がありません(真偽値が要ります)",
      "a: この項目がありません(1以上の整数が要ります)",
      "a: この項目がありません(0以上の整数が要ります)",
      "a: この項目がありません(xかyが要ります)"
    ])
  })

  it("日時はSARIFの日時の形(UTCのISO 8601)だけを受け取る", () => {
    const expected = "t: UTCの日時(2026-12-13T07:35:03.000Zの形)ではありません"
    expect(["2026-12-13T07:35:03Z", "2026-12-13T07:35:03.000Z"].map((text) => utcDateTime(text, "t"))).toStrictEqual([
      Result.succeed("2026-12-13T07:35:03Z"),
      Result.succeed("2026-12-13T07:35:03.000Z")
    ])
    const malformed = ["2026-12-13", "2026-12-13T16:35:03+09:00", "2026-12-13 07:35:03Z", "+012026-12-13T07:35:03Z"]
    const impossible = ["2026-13-40T07:35:03Z", "2026-02-29T00:00:00Z", "2026-12-13T24:00:00Z"]
    expect(new Set([...malformed, ...impossible].map((text) => failure(utcDateTime(text, "t"))))).toStrictEqual(new Set([expected]))
    expect(failure(utcDateTime(1, "t"))).toBe("t: 文字列ではありません")
  })

  it("正しい値はそのまま返す", () => {
    expect([
      index(0, "a"),
      positiveInteger(3, "a"),
      boolean(false, "a"),
      oneOf("b", ["a", "b"], "k"),
      nonEmptyString("x", "a")
    ]).toStrictEqual([Result.succeed(0), Result.succeed(3), Result.succeed(false), Result.succeed("b"), Result.succeed("x")])
    expect(parseJson('{"a":1}', "f")).toStrictEqual(Result.succeed({ a: 1 }))
    const absent = optional(undefined, () => Result.succeed(1))
    assert(Result.isSuccess(absent))
    expect(absent.success).toBeUndefined()
    expect(optional(2, (value) => Result.succeed(value))).toStrictEqual(Result.succeed(2))
  })

  it("配列の要素を順に読み、最初の誤りを要素の場所と一緒に返す", () => {
    expect(arrayOf(["a", "b"], "xs", string)).toStrictEqual(Result.succeed(["a", "b"]))
    expect(failure(arrayOf(["a", 1, 2], "xs", string))).toBe("xs[1]: 文字列ではありません")
    expect(failure(arrayOf({}, "xs", string))).toBe("xs: 配列ではありません")
  })
})
