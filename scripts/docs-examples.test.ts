import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { extractCriterion } from "../src/core/front-matter.ts"

const README = readFileSync(resolve(import.meta.dirname, "../README.md"), "utf8")

const [, CRITERION_EXAMPLE = ""] = /^### 観点ファイルの書き方$.*?^```markdown\n(.*?)\n```$/msu.exec(README) ?? []

describe("文書の例", () => {
  it("READMEの観点ファイルの例から、題と説明とURIを取り出せる", () => {
    expect(extractCriterion("review-criteria/naming.md", CRITERION_EXAMPLE)).toMatchObject({
      rule: {
        id: "review-criteria/naming.md",
        shortDescription: "命名",
        fullDescription: "変数、関数、引数の名前から、その役割が読み取れるかを見る。",
        helpUri: "https://example.com/review-guide/naming"
      }
    })
  })
})
