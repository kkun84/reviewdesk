import { describe, expect, it } from "vitest"
import { commentsOf, hasCommentSyntax, isScriptFile } from "./comments.ts"

const texts = (path: string, source: string): ReadonlyArray<string> =>
  commentsOf(path, source).map(({ start, end }) => source.slice(start, end))

describe("commentsOf", () => {
  it("TypeScriptの行コメントとブロックコメントを、テンプレートの式の中からも取り出す", () => {
    const source = "// 行\nconst a = `x ${/* 式 */ `内 ${{ b: /* 入れ子 */ 1 }.b}`}`\n"
    expect(texts("a.ts", source)).toStrictEqual(["// 行", "/* 式 */", "/* 入れ子 */"])
  })

  it("TypeScriptの文字列、テンプレート、正規表現の中身はコメントとみなさない", () => {
    expect(texts("a.ts", "const a = '// x'\nconst b = `/* x */`\nconst c = /[\"'`]/u // 後\n")).toStrictEqual(["// 後"])
  })

  it("JSONCのコメントを取り出し、文字列の中のスラッシュを除く", () => {
    expect(texts("a.jsonc", `{ "url": "https://a.test/\\"//x", // 行\n/* 複数\n行 */ "b": 1 }`)).toStrictEqual(["// 行", "/* 複数\n行 */"])
  })

  it("CSSのコメントを取り出し、文字列の中を除く", () => {
    expect(texts("a.css", `a::before { content: "/* x */" } /* 注 */\nb { content: '/* y */' }`)).toStrictEqual(["/* 注 */"])
  })

  it("HTMLのコメントを取り出し、閉じていなければ最後までとする", () => {
    expect(texts("a.html", "<!-- a > b --><p>x</p><!-- 途中")).toStrictEqual(["<!-- a > b -->", "<!-- 途中"])
  })

  it.each(["a.yml", "a.yaml", "a.sh"])("%sの、行の先頭か空白の後の番号記号からをコメントとする", (path) => {
    expect(texts(path, "# 先頭\na: b#c # 後\n\td\t# タブ\n")).toStrictEqual(["# 先頭", "# 後", "# タブ"])
  })

  it("シェルの引用符の中と、エスケープした空白の後の番号記号はコメントとみなさない", () => {
    expect(texts("a.sh", `echo "a \\" # x" 'b # y'\necho a\\ # z\necho a\\\\ # コメント\n`)).toStrictEqual(["# コメント"])
  })

  it("閉じていない引用符の後のコメントも取り出す", () => {
    expect(texts("a.yml", "note: it's fine # コメント\n")).toStrictEqual(["# コメント"])
  })

  it("Pythonのコメントを取り出し、文字列とドキュメント文字列の中を除く", () => {
    const source = `"""説明 # x\n"引用" # y"""\na = "\\" # z" + '# w'# 直後\n# 行\n`
    expect(texts("a.py", source)).toStrictEqual(["# 直後", "# 行"])
  })

  it("Pythonの、行をまたいで続く文字列の中は、コメントとみなさない", () => {
    expect(texts("a.py", 'a = "x\\\n # y"\n# 行\n')).toStrictEqual(["# 行"])
  })

  it("PowerShellの文字列に埋め込んだ式の中の文字列は、コメントとみなさない", () => {
    expect(texts("a.ps1", 'Write-Host "$(Get-Label "件数 #1 の合計" (1)) # x" # 後\n')).toStrictEqual(["# 後"])
  })

  it("PowerShellの行コメントとブロックコメントを取り出し、文字列、ヒアドキュメント、語の途中の番号記号を除く", () => {
    const source = "<# 複数\n行 #>\n$a = \"`\" # x\" + 'it''s # y'; # 後\n$b = @'\nit's # z\n'@\n$c = a#b\n# 行\n"
    expect(texts("a.ps1", source)).toStrictEqual(["<# 複数\n行 #>", "# 後", "# 行"])
  })

  it("コメントの書き方を知らない形式では何も返さない", () => {
    expect(texts("a.md", "<!-- x --> # y // z")).toStrictEqual([])
  })
})

describe("isScriptFileとhasCommentSyntax", () => {
  it("TypeScriptとJavaScriptは、どちらの対象にもなる", () => {
    for (const path of ["a.ts", "a.TSX", "a.mts", "a.cts", "a.js", "a.jsx", "a.mjs", "a.cjs"]) {
      expect(isScriptFile(path)).toBe(true)
      expect(hasCommentSyntax(path)).toBe(true)
    }
  })

  it("コメントを持つ他の形式は、hasCommentSyntaxだけの対象になる", () => {
    for (const path of ["a.css", "a.HTML", "a.jsonc", "a.ps1", "a.py", "a.sh", "a.yaml", "a.yml"]) {
      expect(isScriptFile(path)).toBe(false)
      expect(hasCommentSyntax(path)).toBe(true)
    }
  })

  it.each(["a.md", "a.json", "a.pkl"])("%sは、どちらの対象にもならない", (path) => {
    expect(isScriptFile(path)).toBe(false)
    expect(hasCommentSyntax(path)).toBe(false)
  })
})
