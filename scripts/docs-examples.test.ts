import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { parseDiffSpec } from "../src/core/diff-spec.ts"
import { parseFindingsFile } from "../src/core/findings.ts"
import { extractCriterion } from "../src/core/front-matter.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const blockAfter = (path: string, heading: string, language: string): string => {
  const text = readFileSync(resolve(REPO_ROOT, path), "utf8")
  const section = text.slice(text.indexOf(heading))
  const fence = `\`\`\`${language}\n`
  const start = section.indexOf(fence)

  return start === -1 ? "" : section.slice(start + fence.length, section.indexOf("\n```", start))
}

describe("文書の例", () => {
  it("READMEの観点ファイルの例から、題と説明とURIを取り出せる", () => {
    expect(extractCriterion("review-criteria/naming.md", blockAfter("README.md", "### 観点ファイルの書き方", "markdown"))).toMatchObject({
      rule: {
        id: "review-criteria/naming.md",
        shortDescription: "命名",
        fullDescription: "変数、関数、引数の名前から、その役割が読み取れるかを見る。",
        helpUri: "https://example.com/review-guide/naming"
      }
    })
  })

  it("reviewdesk-recordのSKILL.mdの指摘ファイルの例を、パーサーが受け付ける", () => {
    const example = blockAfter("skills/reviewdesk-record/SKILL.md", "### 指摘ファイルを作って検証する", "json")

    expect(Result.getOrThrow(parseFindingsFile(example, "findings.json", "paths"))).toMatchObject({
      criterion: { file: "review-criteria/naming.md" },
      findings: [expect.anything(), expect.objectContaining({ fix: { description: "tmpの宣言を消す", lines: [] } })]
    })
  })

  it("reviewdesk-recordのSKILL.mdの変更の一覧の例を、パーサーが受け付ける", () => {
    const example = blockAfter("skills/reviewdesk-record/SKILL.md", "#### 変更の一覧を書く", "json")

    expect(Result.isSuccess(parseDiffSpec(example, "changes.json"))).toBe(true)
  })
})
