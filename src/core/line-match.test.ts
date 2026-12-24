import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { longestCommonCount } from "../layers/test/longest-common.ts"
import { matchLines, type CommonRun } from "./line-match.ts"

const numbered = (name: string, count: number): ReadonlyArray<string> => Array.from({ length: count }, (_, at) => `${name}${at}`)

const repeated = (count: number): ReadonlyArray<string> => Array.from({ length: count }, () => "}")

const markedEvery = (interval: number, count: number): ReadonlyArray<string> =>
  Array.from({ length: count }, (_, at) => (at % interval === 0 ? "head" : "}"))

const swappedEvery = (interval: number, original: ReadonlyArray<string>): ReadonlyArray<string> => {
  const swapped = [...original]

  for (let at = 0; at < original.length; at += interval) swapped.splice(at, 2, ...original.slice(at, at + 2).toReversed())

  return swapped
}

const bracketed = (count: number): ReadonlyArray<string> =>
  Array.from({ length: count / 4 }, (_, at) => [`if${at}`, "}", "", `return${at}`]).flat()

const commonCount = (runs: ReadonlyArray<CommonRun>): number => runs.reduce((count, run) => count + run.length, 0)

const sameLines = (own: ReadonlyArray<string>, other: ReadonlyArray<string>, length: number): boolean =>
  own.length === length && other.length === length && own.every((text, at) => text === other[at])

const problemsOf = (before: ReadonlyArray<string>, after: ReadonlyArray<string>, runs: ReadonlyArray<CommonRun>): ReadonlyArray<string> => {
  const problems: Array<string> = []
  let last = { before: 0, after: 0 }

  for (const [at, run] of runs.entries()) {
    const own = before.slice(run.before, run.before + run.length)
    const other = after.slice(run.after, run.after + run.length)
    const joined = at > 0 && run.before === last.before && run.after === last.after

    if (run.length === 0 || !sameLines(own, other, run.length)) problems.push(`${at}: 行が一致しない`)

    if (run.before < last.before || run.after < last.after) problems.push(`${at}: 前のかたまりと重なるか、順序が逆`)

    if (joined) problems.push(`${at}: 前のかたまりとつながっている`)
    last = { before: run.before + run.length, after: run.after + run.length }
  }

  return problems
}

const line = fc.constantFrom("a", "b", "c", "d", "", "}")

const lines = (maxLength: number) => fc.array(line, { maxLength })

const pairOfLines = fc.oneof(
  fc.tuple(lines(16), lines(16)),
  fc.tuple(lines(4), lines(60)),
  fc.tuple(lines(60), lines(4)),
  fc.tuple(lines(12), lines(12), lines(12), lines(12)).map(([head, removed, added, tail]) => [
    [...head, ...removed, "before", ...tail],
    [...head, "after", ...added, ...tail]
  ])
)

describe("matchLines", () => {
  it("共通する行のかたまりは、両方の行と一致し、順に並び、数が動的計画法で求めた最大値になる", () => {
    fc.assert(
      fc.property(pairOfLines, ([before = [], after = []]) => {
        const { kind, runs } = matchLines(before, after)

        expect(kind).toBe("complete")
        expect(problemsOf(before, after, runs)).toStrictEqual([])
        expect(commonCount(runs)).toBe(longestCommonCount(before, after))
      }),
      { numRuns: 1000, seed: 121 }
    )
  })

  it("変わった行を挟んで、続いて一致する行を1つのかたまりにまとめる", () => {
    expect(matchLines(["a", "b", "c", "d", "e"], ["a", "b", "C", "new", "d", "e"])).toStrictEqual({
      kind: "complete",
      runs: [
        { before: 0, after: 0, length: 2 },
        { before: 3, after: 4, length: 2 }
      ]
    })
  })

  it.each<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>, number]>([
    ["全ての行が変わった10万行の", numbered("before", 100_000), numbered("after", 100_000), 0],
    [
      "10万行のファイルの100か所で隣り合う2行を入れ替えた",
      numbered("line", 100_000),
      swappedEvery(1000, numbered("line", 100_000)),
      99_900
    ],
    ["短い雛形を、空行と括弧を多く含む1万行に書き換えた", ["start", "", "}"], bracketed(10_000), 2],
    ["空行と括弧を多く含む1万行を、短い雛形に書き換えた", bracketed(10_000), ["start", "", "}"], 2]
  ])("%s差分は打ち切らずに、共通する行を全て見つける", (_, before, after, count) => {
    const { kind, runs } = matchLines(before, after)

    expect(kind).toBe("complete")
    expect(problemsOf(before, after, runs)).toStrictEqual([])
    expect(commonCount(runs)).toBe(count)
  })

  it("100万歩を超えても、一致する行をたどるだけで両方の終わりに着いた差分は、求まった答えを捨てずに返す", () => {
    const same = repeated(1_100_000)

    expect(matchLines(["old", ...same], ["new", ...same])).toStrictEqual({
      kind: "complete",
      runs: [{ before: 1, after: 1, length: 1_100_000 }]
    })
  })

  it("10万行のファイルで離れた2か所を1行ずつ直した差分を、打ち切らずに対応付ける", () => {
    const before = numbered("line", 100_000)

    expect(matchLines(before, before.with(10, "edited").with(99_000, "edited"))).toStrictEqual({
      kind: "complete",
      runs: [
        { before: 0, after: 0, length: 10 },
        { before: 11, after: 11, length: 98_989 },
        { before: 99_001, after: 99_001, length: 999 }
      ]
    })
  })

  it.each<readonly [string, ReadonlyArray<string>, ReadonlyArray<string>]>([
    ["共通する行の並びが大きく入れ替わった", numbered("line", 1500), numbered("line", 1500).toReversed()],
    ["変更後だけが極端に長い", ["}", "end"], ["start", ...repeated(200_000)]],
    ["変更前だけが極端に長い", ["start", ...repeated(200_000)], ["}", "end"]],
    ["同じ行の長い繰り返しがずれて並ぶ", ["start", ...markedEvery(997, 300_000)], [...markedEvery(1009, 300_000), "start"]]
  ])("%s差分は打ち切り、先頭から続く共通の行だけを返す", (_, before, after) => {
    expect(matchLines(before, after)).toStrictEqual({ kind: "truncated", runs: [] })
    expect(matchLines(["keep", "head", ...before], ["keep", "head", ...after])).toStrictEqual({
      kind: "truncated",
      runs: [{ before: 0, after: 0, length: 2 }]
    })
  })
})
