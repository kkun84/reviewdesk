import { describe, expect, it } from "vitest"
import { fencedBlock } from "./markdown.ts"

describe("fencedBlock", () => {
  it("中身より長いバッククォートで囲み、中身の中のバッククォートでブロックが閉じないようにする", () => {
    expect(fencedBlock("a ```` b", "text")).toBe("`````text\na ```` b\n`````")
  })

  it("バッククォートが無ければ3つで囲む", () => {
    expect(fencedBlock("理由", "text")).toBe("```text\n理由\n```")
  })
})
