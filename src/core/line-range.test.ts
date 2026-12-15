import { describe, expect, it } from "vitest"
import { describeLines, describeRanges, lineRanges, linesOutside } from "./line-range.ts"

describe("lineRanges", () => {
  it("続く行を1つの範囲にまとめ、離れた行は別の範囲にする", () => {
    expect(lineRanges([3, 4, 5, 9, 11, 12])).toStrictEqual([
      { startLine: 3, endLine: 5 },
      { startLine: 9, endLine: 9 },
      { startLine: 11, endLine: 12 }
    ])
    expect(lineRanges([])).toStrictEqual([])
  })
})

describe("linesOutside", () => {
  it("範囲の全ての行があれば、外の行は無い", () => {
    expect(linesOutside({ startLine: 2, endLine: 4 }, [1, 2, 3, 4, 5])).toStrictEqual([])
    expect(linesOutside({ startLine: 3, endLine: 3 }, [3])).toStrictEqual([])
  })

  it("範囲の前、間、後ろで欠けた行を、続く行ごとの範囲で返す", () => {
    expect(linesOutside({ startLine: 1, endLine: 10 }, [3, 4, 7])).toStrictEqual([
      { startLine: 1, endLine: 2 },
      { startLine: 5, endLine: 6 },
      { startLine: 8, endLine: 10 }
    ])
  })

  it("範囲の外の行は数えない", () => {
    expect(linesOutside({ startLine: 5, endLine: 6 }, [1, 4, 7, 9])).toStrictEqual([{ startLine: 5, endLine: 6 }])
    expect(linesOutside({ startLine: 5, endLine: 6 }, [])).toStrictEqual([{ startLine: 5, endLine: 6 }])
    expect(linesOutside({ startLine: 5, endLine: 6 }, [4, 5, 7])).toStrictEqual([{ startLine: 6, endLine: 6 }])
    expect(linesOutside({ startLine: 5, endLine: 6 }, [6, 7])).toStrictEqual([{ startLine: 5, endLine: 5 }])
  })

  it("終わりがとても大きい範囲でも、行を1つずつ並べずに求める", () => {
    expect(linesOutside({ startLine: 1, endLine: Number.MAX_SAFE_INTEGER }, [1, 2])).toStrictEqual([
      { startLine: 3, endLine: Number.MAX_SAFE_INTEGER }
    ])
  })
})

describe("describeRanges", () => {
  it("1行の範囲は行番号だけにし、複数行の範囲は〜でつなぐ", () => {
    expect(
      describeRanges([
        { startLine: 3, endLine: 5 },
        { startLine: 9, endLine: 9 }
      ])
    ).toBe("3〜5、9")
  })
})

describe("describeLines", () => {
  it("続く行を範囲にまとめる", () => {
    expect(describeLines([3, 4, 5, 9, 11, 12])).toBe("3〜5、9、11〜12")
  })
})
