import { describe, expect, it } from "vitest"
import { lineSegments } from "./text-marks.ts"

const range = (startLine: number, startCharacter: number, endLine: number, endCharacter: number) => ({
  startLine,
  startCharacter,
  endLine,
  endCharacter
})

describe("lineSegments", () => {
  it("範囲の掛かる文字だけに印を付ける", () => {
    expect(lineSegments("let tmp2 = 1", 3, [range(3, 4, 3, 8)])).toStrictEqual([
      { text: "let ", marked: false },
      { text: "tmp2", marked: true },
      { text: " = 1", marked: false }
    ])
  })

  it("複数の行にまたがる範囲は、開始行の開始列から末尾まで、途中の行全体、終了行の先頭から終了列までに印を付ける", () => {
    const ranges = [range(1, 2, 3, 1)]

    expect([lineSegments("abcd", 1, ranges), lineSegments("ef", 2, ranges), lineSegments("gh", 3, ranges)]).toStrictEqual([
      [
        { text: "ab", marked: false },
        { text: "cd", marked: true }
      ],
      [{ text: "ef", marked: true }],
      [
        { text: "g", marked: true },
        { text: "h", marked: false }
      ]
    ])
  })

  it("重なる範囲をまとめ、範囲の外の行には印を付けない", () => {
    const ranges = [range(0, 0, 0, 2), range(0, 1, 0, 3)]

    expect([lineSegments("abcd", 0, ranges), lineSegments("abcd", 1, ranges), lineSegments("", 0, ranges)]).toStrictEqual([
      [
        { text: "abc", marked: true },
        { text: "d", marked: false }
      ],
      [{ text: "abcd", marked: false }],
      []
    ])
  })
})
