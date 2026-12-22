import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { diffRows, type DiffRow } from "./diff-rows.ts"

const lines = fc.array(fc.constantFrom("a", "b", "c", "d", ""), { maxLength: 16 })

type Rows = ReadonlyArray<DiffRow> | undefined

const linesOn = (side: "before" | "after", rows: Rows) =>
  rows?.flatMap((row) => {
    const line = row[side]

    return line === null ? [] : [[line, row.text]]
  })

describe("diffRows", () => {
  it("変わらない行は前後の行番号を、消えた行は前の、増えた行は後の行番号を持つ", () => {
    expect(diffRows(["a", "b", "c"], ["a", "B", "c", "d"])).toStrictEqual([
      { kind: "context", before: 0, after: 0, text: "a" },
      { kind: "removed", before: 1, after: null, text: "b" },
      { kind: "added", before: null, after: 1, text: "B" },
      { kind: "context", before: 2, after: 2, text: "c" },
      { kind: "added", before: null, after: 3, text: "d" }
    ])
  })

  it("前が空なら全部を増えた行にする", () => {
    expect(diffRows([], ["x"])).toStrictEqual([{ kind: "added", before: null, after: 0, text: "x" }])
  })

  it("増えた行を除けば変更前の、消えた行を除けば変更後の、全ての行が順に並ぶ", () => {
    fc.assert(
      fc.property(lines, lines, (before, after) => {
        const rows = diffRows(before, after)

        expect(linesOn("before", rows)).toStrictEqual([...before.entries()])
        expect(linesOn("after", rows)).toStrictEqual([...after.entries()])
      }),
      { numRuns: 500, seed: 121 }
    )
  })

  it("変更が大きすぎる差分では、行を返さない", () => {
    const before = Array.from({ length: 1500 }, (_, at) => `line${at}`)

    expect(diffRows(before, before.toReversed())).toBeUndefined()
  })
})
