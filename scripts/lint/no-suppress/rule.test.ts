import { describe, expect, it } from "vitest"
import { findSuppressions, suppressionDirectives } from "./rule.ts"

const [OXLINT = "", TS_EXPECT = ""] = suppressionDirectives()

describe("findSuppressions", () => {
  it.each(suppressionDirectives())("コメントの%sを見つける", (directive) => {
    expect(findSuppressions("a.ts", `const a = 1\n  // ${directive}-next-line: 理由\n`)).toStrictEqual([
      { line: 2, column: 3, message: `suppression comment is forbidden: ${directive}` }
    ])
  })

  it("指示の名前は、部品を連結して実際の綴りになる", () => {
    expect(suppressionDirectives()).toHaveLength(11)
    expect(OXLINT).toBe(["oxlint", "disable"].join("-"))
    expect(TS_EXPECT).toBe(["@ts", "expect", "error"].join("-"))
  })

  it.each([
    ["a.tsx", `/* ${OXLINT}-all */`],
    ["a.css", `/* ${OXLINT} */`],
    ["a.html", `<!-- ${OXLINT} -->`],
    ["a.jsonc", `{ /* ${OXLINT} */ }`],
    ["a.sh", `#!/usr/bin/env bash\n# ${OXLINT}`],
    ["a.yml", `a: 1 # ${OXLINT}`]
  ])("%sのコメントを検査する", (path, source) => {
    expect(findSuppressions(path, `${source}\n`)).toHaveLength(1)
  })

  it("1つのコメントに指示が2つあれば、2つとも返す", () => {
    expect(findSuppressions("a.ts", `// ${OXLINT} ${TS_EXPECT}\n`)).toHaveLength(2)
  })

  it("指示の無いコメント、文字列の中の指示、Markdownの文は違反にしない", () => {
    expect(findSuppressions("a.ts", "// 注\nconst x = 1\n")).toStrictEqual([])
    expect(findSuppressions("a.ts", `const s = "// ${OXLINT} lint"\n`)).toStrictEqual([])
    expect(findSuppressions("a.md", `Use \`${OXLINT}\` in prose.\n`)).toStrictEqual([])
  })
})
