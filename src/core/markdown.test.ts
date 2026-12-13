import { describe, expect, it } from "vitest"
import { fencedBlock, inlineText, relativeLink, table } from "./markdown.ts"

describe("inlineText", () => {
  it("記号を文字のまま出すように、ASCIIの記号をすべてバックスラッシュで打ち消す", () => {
    expect(inlineText("**a** _b_ [c](d) <e> `f` #g |h| \\i")).toBe(
      "\\*\\*a\\*\\* \\_b\\_ \\[c\\]\\(d\\) \\<e\\> \\`f\\` \\#g \\|h\\| \\\\i"
    )
  })

  it("改行を空白にして、1行に収める", () => {
    expect(inlineText("a\r\nb\rc\nd")).toBe("a b c d")
  })

  it("日本語と英数字はそのまま残す", () => {
    expect(inlineText("観点 naming 1")).toBe("観点 naming 1")
  })
})

describe("fencedBlock", () => {
  it("中身より長いバッククォートで囲み、中身の中のバッククォートでブロックが閉じないようにする", () => {
    expect(fencedBlock("a ```` b", "text")).toBe("`````text\na ```` b\n`````")
  })

  it("バッククォートが無ければ3つで囲む", () => {
    expect(fencedBlock("理由", "text")).toBe("```text\n理由\n```")
  })
})

describe("table", () => {
  it("見出しと区切りの行を付けて、行ごとにセルを縦棒で区切る", () => {
    expect(
      table(
        ["a", "b"],
        [
          ["1", "2"],
          ["3", "4"]
        ]
      )
    ).toBe("| a | b |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |")
  })
})

describe("relativeLink", () => {
  it("区切りごとにパーセント符号化し、丸括弧と縦棒も符号化して、表のセルとリンクの終わりを崩さない", () => {
    expect(relativeLink(["after", "src", "my file (1)|x#.c"], "L6")).toBe("after/src/my%20file%20%281%29%7Cx%23.c#L6")
  })

  it("フラグメントが無ければ#を付けない", () => {
    expect(relativeLink(["files", "日本語.c"], undefined)).toBe("files/%E6%97%A5%E6%9C%AC%E8%AA%9E.c")
  })
})
