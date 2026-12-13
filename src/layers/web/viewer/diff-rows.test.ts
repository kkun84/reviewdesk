import { describe, expect, it } from "vitest"
import { diffRows } from "./diff-rows.ts"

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
})
