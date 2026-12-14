import { describe, expect, it } from "vitest"
import { anchorIn } from "./anchor.ts"

const SNAPSHOT = ["a", "b", "c", "d", "e"].join("\n")

describe("anchorIn", () => {
  it("指摘の行がそのまま残っていれば、今の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, SNAPSHOT, 2, 3)).toStrictEqual({ kind: "current", startLine: 2, endLine: 3 })
  })

  it("前に行が足されてずれただけなら、ずれた先の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["x", "y", "a", "b", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({
      kind: "current",
      startLine: 4,
      endLine: 5
    })
  })

  it("前の行が消されてずれただけなら、ずれた先の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["c", "d", "e"].join("\n"), 3, 4)).toStrictEqual({ kind: "current", startLine: 1, endLine: 2 })
  })

  it("指摘の範囲の外が変わっても、範囲の行が同じなら今の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "c", "D", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "current", startLine: 2, endLine: 3 })
  })

  it("範囲の行が1行でも変わったら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "C", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(SNAPSHOT, ["a", "B", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("範囲の行が消えたら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("範囲の行の間に行が足されたら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "x", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("改行の書き方の違いは、変更として扱わない", () => {
    expect(anchorIn(SNAPSHOT, SNAPSHOT.replaceAll("\n", "\r\n"), 4, 4)).toStrictEqual({ kind: "current", startLine: 4, endLine: 4 })
  })

  it("今のファイルが無ければ、ファイルが消えたとする", () => {
    expect(anchorIn(SNAPSHOT, undefined, 2, 3)).toStrictEqual({ kind: "deleted" })
  })
})
