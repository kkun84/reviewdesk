import { describe, expect, it } from "vitest"
import { findComments } from "./rule.ts"

describe("findComments", () => {
  it("行コメントを位置付きで見つける", () => {
    expect(findComments("a.ts", `const x = 1\n  // note\n`)).toStrictEqual([
      { line: 2, column: 3, message: `comment is not allowed: // note` }
    ])
  })

  it("ブロックコメントとJSDocを見つけ、1行目だけを示す", () => {
    const source = `/** doc\n * more */\nconst x = /* inline */ 1\n`
    expect(findComments("a.ts", source).map((finding) => [finding.line, finding.message])).toStrictEqual([
      [1, `comment is not allowed: /** doc`],
      [3, `comment is not allowed: /* inline */`]
    ])
  })

  it("文字列、テンプレート、正規表現の中のスラッシュはコメントとみなさない", () => {
    const source = [`const a = "// text"`, `const b = \`/* \${a} */\``, `const c = /\\/\\/x/`, ""].join("\n")
    expect(findComments("a.ts", source)).toStrictEqual([])
  })

  it("シェバンはコメントとみなさない", () => {
    expect(findComments("a.mjs", "#!/usr/bin/env node\nexport {}\n")).toStrictEqual([])
    expect(findComments("a.ts", "#!/usr/bin/env node\nexport {}\n")).toStrictEqual([])
  })

  it("構文の誤りは、検査できないことを違反として返す", () => {
    const [finding] = findComments("a.ts", "const = 1\n")
    expect(finding?.message).toMatch(/^cannot parse: /)
  })
})
