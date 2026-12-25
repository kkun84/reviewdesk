import { describe, expect, it } from "vitest"
import { findJaSpaces, hasProse, removeJaSpaces } from "./rule.ts"

const spaced = (text: string): string => text.replaceAll("_", "\u0020")

const fixed = (path: string, text: string): string => removeJaSpaces(path, spaced(text))

describe("どの空白を消すか", () => {
  it.each([
    ["日本語_URL", "日本語URL"],
    ["URL_の", "URLの"],
    ["7_日", "7日"],
    ["サーバー_URL", "サーバーURL"],
    ["日本語_URL_と_WXT", "日本語URLとWXT"],
    ["v1.2-rc_の", "v1.2-rcの"],
    ["終わり。_Next", "終わり。Next"]
  ])("%sの、和文と英数字の間の空白を消す", (input, output) => {
    expect(fixed("a.json", input)).toBe(spaced(output))
  })

  it.each(["日本語URL", "日本語__URL", "a_b", "日_本", "日本語_(URL)", "..._日本語", "-_日本語"])("%sはそのままにする", (input) => {
    expect(fixed("a.json", input)).toBe(spaced(input))
  })

  it("URLの中と、課題の番号の後の空白は残す", () => {
    expect(fixed("a.json", "https://example.test/日本語_URL")).toBe(spaced("https://example.test/日本語_URL"))
    expect(fixed("a.json", "HttpS://example.test/日本語_URL")).toBe(spaced("HttpS://example.test/日本語_URL"))
    expect(fixed("a.json", "#5_をマージ")).toBe(spaced("#5_をマージ"))
  })

  it("行と列を1から数え、絵文字の後でも位置がずれない", () => {
    expect(findJaSpaces("a.json", spaced("😀\n😀日本語_URL"))).toStrictEqual([
      { line: 2, column: 6, message: "remove the space between Japanese and ASCII" }
    ])
    expect(fixed("a.json", "😀日本語_URL")).toBe(spaced("😀日本語URL"))
  })
})

describe("Markdown", () => {
  it("インラインコードの外側の空白は消し、中身は残す", () => {
    expect(fixed("a.md", "の_`日本語_URL`_の")).toBe(spaced("の`日本語_URL`の"))
    expect(fixed("a.md", "``日本語_URL_`_日本語_URL``")).toBe(spaced("``日本語_URL_`_日本語_URL``"))
    expect(fixed("a.md", "`日本語_URL\nmore`")).toBe(spaced("`日本語_URL\nmore`"))
  })

  it("空行をまたぐか、長さの違うバッククォートでは、インラインコードにならない", () => {
    expect(fixed("a.md", "`日本語_URL\n\nx`")).toBe(spaced("`日本語URL\n\nx`"))
    expect(fixed("a.md", "`日本語_URL\n___\nx`")).toBe(spaced("`日本語URL\n___\nx`"))
    expect(fixed("a.md", "`日本語_URL``")).toBe(spaced("`日本語URL``"))
  })

  it.each([
    ["バッククォートの囲み", "```ts\n日本語_URL\n\n日本語_URL\n```\n"],
    ["チルダの囲み", "~~~\n日本語_URL\n```\n日本語_URL\n~~~\n"],
    ["長い囲みの中の短い囲み", "````\n```\n日本語_URL\n```\n日本語_URL\n````\n"],
    ["空行の後の字下げ", "段落\n\n____日本語_URL\n____日本語_URL\n"],
    ["YAMLの前付け", "---\ntitle:_日本語_URL\n---\n"]
  ])("%sのコードには触らず、その後の文は直す", (_name, code) => {
    expect(fixed("a.md", `${code}日本語_URL`)).toBe(spaced(`${code}日本語URL`))
  })

  it("閉じていない囲みは、最後までコードとみなす", () => {
    expect(fixed("a.md", "```\n日本語_URL\n")).toBe(spaced("```\n日本語_URL\n"))
  })

  it("行の中の3つのバッククォートを囲みの始まりとみなさない", () => {
    expect(fixed("a.md", "```code```\n日本語_URL\n")).toBe(spaced("```code```\n日本語URL\n"))
  })

  it("段落に続く字下げはコードとみなさない", () => {
    expect(fixed("a.md", "段落\n____日本語_URL")).toBe(spaced("段落\n____日本語URL"))
  })

  it("リンクの後と、番号付きの箇条書きの印の後の空白は残す", () => {
    expect(fixed("a.md", "[Nix](https://nixos.org/)_は")).toBe(spaced("[Nix](https://nixos.org/)_は"))
    expect(fixed("a.md", "[Nix](a_(b))_は")).toBe(spaced("[Nix](a_(b))_は"))
    expect(fixed("a.md", "[text][ref]_の")).toBe(spaced("[text][ref]_の"))
    expect(fixed("a.md", "1._日本語")).toBe(spaced("1._日本語"))
  })

  it.each([">_1._日本語", "##_1._概要", "-_1._日本語", ">_>___2._日本語"])("%sの、番号の後の空白は残す", (text) => {
    expect(fixed("a.md", text)).toBe(spaced(text))
  })

  it("見出しの番号記号は、課題の番号とみなさない", () => {
    expect(fixed("a.md", "#_見出し")).toBe(spaced("#_見出し"))
    expect(fixed("a.md", "#_WXT_の")).toBe(spaced("#_WXTの"))
  })
})

describe("コメントを持つ形式", () => {
  it.each([
    ["a.ts", "const_日本語 = '日本語_URL' // 日本語_URL", "const_日本語 = '日本語_URL' // 日本語URL"],
    ["a.tsx", "/* 日本語_URL */ const a = `日本語_URL`", "/* 日本語URL */ const a = `日本語_URL`"],
    ["a.yml", "a: 日本語_URL # 日本語_URL", "a: 日本語_URL # 日本語URL"],
    ["a.sh", "echo 日本語_URL # 日本語_URL", "echo 日本語_URL # 日本語URL"]
  ])("%sはコメントだけを直す", (path, input, output) => {
    expect(fixed(path, input)).toBe(spaced(output))
  })
})

describe("HTML", () => {
  it("文と、引用符で囲んだ属性の値を直す", () => {
    expect(fixed("a.html", '<a title="日本語_URL > x">保存した_URL</a>')).toBe(spaced('<a title="日本語URL > x">保存したURL</a>'))
  })

  it("コメント、スクリプト、スタイルには触らず、その後の文は直す", () => {
    for (const code of ["<!-- x > 日本語_URL -->", "<script>日本語_URL</script>", "<style>日本語_URL</style>"]) {
      expect(fixed("a.html", `${code}<p>日本語_URL</p>`)).toBe(spaced(`${code}<p>日本語URL</p>`))
    }
  })
})

describe("検査しない所の中の絵文字", () => {
  it.each([
    ["a.md", "`🎉`_と_日本語_URL", "`🎉`と_日本語URL"],
    ["a.md", "```\n🎉🎉\n```\n日本語_URL", "```\n🎉🎉\n```\n日本語URL"],
    ["a.md", "https://example.test/🎉_日本語_URL", "https://example.test/🎉_日本語URL"],
    ["a.ts", 'const a = "𠮷野家" // 日本語_URL', 'const a = "𠮷野家" // 日本語URL'],
    ["a.yml", "a: 🎉 # 日本語_URL", "a: 🎉 # 日本語URL"],
    ["a.html", "<!-- 🎉 --><p>日本語_URL</p>", "<!-- 🎉 --><p>日本語URL</p>"]
  ])("%sの%sで、後ろの空白だけを消す", (path, input, output) => {
    expect(fixed(path, input)).toBe(spaced(output))
  })
})

describe("改行がCRLFのMarkdown", () => {
  it("囲みと前付けのコードには触らず、その後の文は直す", () => {
    const code = "---\r\ntitle:_日本語_URL\r\n---\r\n```\r\n日本語_URL\r\n```\r\n\r\n____日本語_URL\r\n"
    expect(fixed("a.md", `${code}日本語_URL\r\n`)).toBe(spaced(`${code}日本語URL\r\n`))
  })
})

describe("hasProse", () => {
  it("文かコメントを持つ形式だけを対象にする", () => {
    expect(["a.md", "a.json", "a.html", "a.ts", "a.yml", "a.txt", "a.png"].filter((path) => hasProse(path))).toStrictEqual([
      "a.md",
      "a.json",
      "a.html",
      "a.ts",
      "a.yml"
    ])
  })
})
