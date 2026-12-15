import { describe, expect, it } from "vitest"
import { fencedBlock, fencedText } from "./markdown.ts"

describe("fencedBlock", () => {
  it("中身より長いバッククォートで囲み、中身の中のバッククォートでブロックが閉じないようにする", () => {
    expect(fencedBlock("a ```` b", "text")).toBe("`````text\na ```` b\n`````")
  })

  it("バッククォートが無ければ3つで囲む", () => {
    expect(fencedBlock("理由", "text")).toBe("```text\n理由\n```")
  })
})

describe("fencedText", () => {
  it.each(["", "理由", "a ```` b", "# 見出し\n\n```c\nint a;\n```\n"])("fencedBlockで囲んだ中身を取り出す(%j)", (text) => {
    expect(fencedText(fencedBlock(text, "markdown"), "markdown")).toBe(text)
  })

  it.each([
    ["囲みが無い", "# 見出し"],
    ["言語名が違う", "```text\n理由\n```"],
    ["閉じる区切りの長さが違う", "````markdown\n理由\n```"],
    ["区切りが中身のバッククォートより短い", "```markdown\na ```` b\n```"],
    ["区切りしか無い", "```"]
  ])("fencedBlockで書き直せない文は読まない(%s)", (_, block) => {
    expect(fencedText(block, "markdown")).toBeUndefined()
  })
})
