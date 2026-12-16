import { describe, expect, it } from "vitest"
import { diffRows } from "./diff-rows.ts"
import { splitRows } from "./split-rows.ts"

const texts = (rows: ReturnType<typeof splitRows>): ReadonlyArray<string> =>
  rows.map((row) => `${row.before?.text ?? "_"}|${row.after?.text ?? "_"}`)

describe("splitRows", () => {
  it("同じ行は左右に並べ、消した行と足した行は続いた組ごとに上から並べる", () => {
    expect(texts(splitRows(diffRows(["a", "b", "c", "d"], ["a", "B", "B2", "c", "e"])))).toStrictEqual(["a|a", "b|B", "_|B2", "c|c", "d|e"])
  })

  it("足した行の後に消した行が来たら、別の組にする", () => {
    expect(
      texts(
        splitRows([
          { kind: "added", before: null, after: 0, text: "x" },
          { kind: "removed", before: 0, after: null, text: "y" }
        ])
      )
    ).toStrictEqual(["_|x", "y|_"])
  })
})
