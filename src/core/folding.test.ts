import { describe, expect, it } from "vitest"
import { collapsedFolds, foldedLines } from "./folding.ts"

const at = (startLine: number, endLine = startLine) => ({ startLine, endLine })

describe("foldedLines", () => {
  it("指摘の行と、その前後3行を残して、前、間、後ろの行を畳む", () => {
    expect(foldedLines(100, [at(20, 22), at(60)])).toStrictEqual([at(1, 16), at(26, 56), at(64, 100)])
  })

  it("指摘の並びによらず、重なる指摘と離れた指摘を同じように畳む", () => {
    expect(foldedLines(100, [at(60), at(20, 22), at(21)])).toStrictEqual([at(1, 16), at(26, 56), at(64, 100)])
  })

  it("続けて3行に満たない部分は畳まない", () => {
    expect(foldedLines(20, [at(6), at(15)])).toStrictEqual([])
    expect(foldedLines(21, [at(7), at(17)])).toStrictEqual([at(1, 3), at(11, 13)])
  })

  it("ファイルの端に近い指摘でも、ファイルの外の行を返さない", () => {
    expect(foldedLines(10, [at(1)])).toStrictEqual([at(5, 10)])
    expect(foldedLines(10, [at(10)])).toStrictEqual([at(1, 6)])
  })

  it("指摘が無ければ畳まない", () => {
    expect(foldedLines(100, [])).toStrictEqual([])
  })
})

describe("collapsedFolds", () => {
  const folds = [at(1, 16), at(26, 56), at(64, 100)]

  it("先頭の行だけが見え、続きが隠れている部分を返す", () => {
    expect(collapsedFolds(100, folds, [at(1), at(17, 26), at(57, 64)])).toStrictEqual(folds)
  })

  it("開いた部分は返さない", () => {
    expect(collapsedFolds(100, folds, [at(1), at(17, 64)])).toStrictEqual([at(1, 16), at(64, 100)])
    expect(collapsedFolds(100, folds, [at(1, 40)])).toStrictEqual([])
  })

  it("途中までしか隠れていない部分は返さない", () => {
    expect(collapsedFolds(100, folds, [at(17, 26), at(40, 60)])).toStrictEqual([])
    expect(collapsedFolds(100, folds, [at(17, 26), at(56, 60)])).toStrictEqual([])
  })

  it("画面の下端で切れて、続きが見えない部分は、ファイルの末尾まで畳む部分だけを返す", () => {
    expect(collapsedFolds(100, folds, [at(17, 26)])).toStrictEqual([])
    expect(collapsedFolds(100, folds, [at(57, 64)])).toStrictEqual([at(64, 100)])
  })

  it("先頭の行が見えない部分は返さない", () => {
    expect(collapsedFolds(100, folds, [at(18, 24)])).toStrictEqual([])
  })
})
