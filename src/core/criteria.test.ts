import { describe, expect, it } from "vitest"
import { conflictingCriteria, criterionId, findingsFileName, isCriteriaFile } from "./criteria.ts"

describe("criteria", () => {
  it("相対パスから拡張子を除いてIDにする", () => {
    expect(criterionId("security/input.md")).toBe("security/input")
    expect(criterionId("NAMING.MD")).toBe("NAMING")
    expect(criterionId("v1.md-rules/naming.md")).toBe("v1.md-rules/naming")
  })

  it("IDの/を指摘ファイルの名前に使わない", () => {
    expect(findingsFileName("security/input")).toBe("security__input.jsonl")
  })

  it("指摘ファイルの名前が重なる観点を挙げる", () => {
    expect(conflictingCriteria(["a/b", "a__b", "c", "A", "a"])).toStrictEqual(["a/b", "a__b", "A", "a"])
    expect(conflictingCriteria(["a", "b"])).toStrictEqual([])
  })

  it("Markdownだけを観点ファイルにする", () => {
    expect([isCriteriaFile("a.md"), isCriteriaFile("a.MD"), isCriteriaFile("a.md.txt")]).toStrictEqual([true, true, false])
  })
})
