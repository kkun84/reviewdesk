import { describe, expect, it } from "vitest"
import { extractCriterion } from "./front-matter.ts"

const ruleOf = (markdown: string, file = "rules/naming.md") => extractCriterion(file, markdown).rule

describe("extractCriterionの題", () => {
  it.each([
    ["フロントマターのshortDescription", "---\nname: n\ntitle: t\nshortDescription: 命名規則\n---\n# 見出し\n", "命名規則"],
    ["フロントマターのtitle", "---\nname: n\ntitle: 命名\n---\n# 見出し\n", "命名"],
    ["フロントマターのname", "---\nname: security-audit\n---\n# 見出し\n", "security-audit"],
    ["改行がCRLFのフロントマター", "---\r\ntitle: 命名\r\n---\r\n# 見出し\r\n", "命名"],
    ["先頭の見出し", "本文\n\n## エラー処理の原則 ##\n\n# 次の見出し\n", "エラー処理の原則"],
    ["題の無いフロントマターの後の見出し", "---\nowner: a\ntitle:\n---\n# 命名\n", "命名"],
    ["閉じていないフロントマターの後の見出し", "---\ntitle: 題ではない\n# 命名\n", "命名"],
    ["空の引用符だけの題の後の見出し", "---\ntitle: \"\"\nname: ''\n---\n# 命名\n", "命名"],
    ["中身の無いフロントマターの後の区切り", "---\n---\ntitle: 題ではない\n---\n# 命名\n", "命名"],
    ["中身の無いフロントマターの後の見出し", "---\n---\n# 命名\n", "命名"],
    ["フロントマターではない区切りの後の見出し", "本文\n---\ntitle: 題ではない\n---\n# 命名\n", "命名"],
    ["コメントのあるフロントマターの後の見出し", "---\n# 見出しではない\nowner: a\n---  \n# 命名\n", "命名"],
    ["改行で終わらない区切りの後のファイル名", "---\nowner: a\n---", "naming"],
    ["字下げと空白の多い見出し", "   ##   命名\n", "命名"],
    ["#で終わる見出し", "# C#\n", "C#"],
    ["#で終わり、閉じる記法もある見出し", "## C#  ##\n", "C#"],
    ["コードブロックの後の見出し", "```sh\n# comment\n```\n\n## 命名規則\n", "命名規則"],
    ["波線のコードブロックの後の見出し", "~~~\n# comment\n```\n# comment\n~~~~\n## 命名規則\n", "命名規則"],
    ["長い囲みの中に短い囲みのあるコードブロックの後の見出し", "````\n# a\n```\n# b\n```` c\n# d\n  `````  \n# 命名\n", "命名"],
    ["行の中のコードの後の見出し", "``` a`b\n# 命名\n", "命名"],
    ["行の途中にコードブロックの記号がある文の後の見出し", "囲みは ```\n# 命名\n", "命名"],
    ["字下げしたコードの後の見出し", "\t# comment\n    # comment\n# 命名\n", "命名"],
    ["閉じていないコードブロックだけの時のファイル名", "```\n# comment\n", "naming"],
    ["ファイル名", "ただの箇条書き\n#タグ\nC # 行の途中\n", "naming"],
    ["区切りに続く文字のあるフロントマターの後の見出し", "---\ntitle: 題ではない\n---x\n# 命名\n", "命名"]
  ])("%sから補う", (_label, markdown, title) => {
    expect(ruleOf(markdown).shortDescription).toBe(title)
  })

  it.each([
    ["skills/perf-check/SKILL.md", "perf-check"],
    ["SKILL.md", "SKILL"],
    ["rules/v1.2.txt", "v1.2"],
    ["rules/.hidden", ".hidden"],
    ["rules/README", "README"]
  ])("題も見出しも無い%sは、%sにする", (file, title) => {
    expect(ruleOf("本文\n", file).shortDescription).toBe(title)
  })

  it("指摘ファイルに書いた題を優先する", () => {
    expect(extractCriterion("a.md", "---\ntitle: 命名\n---\n", "明示した題").rule.shortDescription).toBe("明示した題")
  })
})

describe("extractCriterionのフロントマターの値", () => {
  it.each([
    ["そのままの値", "名前 # を見る。", "名前 # を見る。"],
    ["二重引用符の値", '"a\\n\\"b\\"\\u3042"', 'a\n"b"あ'],
    ["戻せないエスケープのある二重引用符の値", '"\\x"', "\\x"],
    ["引用符の値", "'変数''関数の名前'", "変数'関数の名前"],
    ["左だけの二重引用符", '"a', '"a'],
    ["右だけの二重引用符", 'a"', 'a"'],
    ["左だけの引用符", "'a", "'a"],
    ["右だけの引用符", "a'", "a'"],
    ["1文字の引用符", "'", "'"],
    ["1文字の二重引用符", '"', '"'],
    ["引用符の中の前後の空白", "' a '", "a"],
    ["縦棒で始まる1行の値", "|a", "|a"],
    ["縦棒で終わる1行の値", "a|", "a|"],
    ["折りたたむ複数行の値", ">-\n  1行目\n  2行目", "1行目 2行目"],
    ["改行を残す複数行の値", "|\n  1行目\n\n  2行目", "1行目\n\n2行目"]
  ])("%sを読む", (_label, written, value) => {
    expect(ruleOf(`---\ndescription: ${written}\nowner: a\n---\n`).fullDescription).toBe(value)
  })

  it("フロントマターの終わりまで続く複数行の値と、コロンの前後の空白を読む", () => {
    expect(ruleOf("---\ntitle:命名\ndescription : >\n  1行目\n  2行目\n---\n")).toMatchObject({
      shortDescription: "命名",
      fullDescription: "1行目 2行目"
    })
  })

  it("入れ子の項目を無視し、同じ項目が2つあれば先の方を使う", () => {
    expect(ruleOf("---\nmeta:\n  title: 入れ子\ntitle: 先\ntitle: 後\n---\n").shortDescription).toBe("先")
  })

  it("長い値を1024文字までに切り、サロゲートペアの途中では切らない", () => {
    expect(ruleOf(`---\ndescription: ${"あ".repeat(1200)}\n---\n`).fullDescription).toBe("あ".repeat(1024))
    expect(ruleOf(`---\ndescription: ${"あ".repeat(1023)}😀\n---\n`).fullDescription).toBe("あ".repeat(1023))
  })

  it("httpかhttpsのhelpUriだけを使う", () => {
    expect(ruleOf("---\nhelpUri: https://example.com/naming\n---\n").helpUri).toBe("https://example.com/naming")
    expect(ruleOf("---\nhelpUri: javascript:alert(1)\n---\n").helpUri).toBeUndefined()
  })
})

describe("extractCriterionの本文", () => {
  it("フロントマターを含む全文と、ファイルのパスを残す", () => {
    const markdown = "---\ntitle: 命名\n---\n# 命名\n"

    expect(extractCriterion("rules/naming.md", markdown).document).toStrictEqual({ ruleId: "rules/naming.md", body: markdown })
  })
})
