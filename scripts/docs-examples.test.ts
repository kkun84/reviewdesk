import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Result } from "effect"
import { assert, describe, expect, it } from "vitest"
import { parseDiffSpec } from "../src/core/diff-spec.ts"
import { parseFindingsFile } from "../src/core/findings.ts"
import { extractCriterion } from "../src/core/front-matter.ts"
import { isObject, parseJson } from "../src/core/json-reader.ts"
import { parseSarif } from "../src/core/parse-run.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const blockAfter = (path: string, heading: string, language: string): string => {
  const text = readFileSync(resolve(REPO_ROOT, path), "utf8")
  const section = text.slice(text.indexOf(heading))
  const fence = `\`\`\`${language}\n`
  const start = section.indexOf(fence)

  return start === -1 ? "" : section.slice(start + fence.length, section.indexOf("\n```", start))
}

const withResult = (logText: string, resultText: string): string => {
  const log = Result.getOrThrow(parseJson(logText, "log"))
  const result = Result.getOrThrow(parseJson(resultText, "result"))
  const runs = isObject(log) && Array.isArray(log["runs"]) ? log["runs"] : []
  const run = isObject(runs[0]) ? runs[0] : {}

  return JSON.stringify({ ...(isObject(log) ? log : {}), runs: [{ ...run, results: [result] }] })
}

const jsonBlockAfter = (path: string, heading: string): string => blockAfter(path, heading, "json")

describe("文書の例", () => {
  it("docs/review-run-format.mdの結果ファイルの例を、読み手が開ける", () => {
    expect(parseSarif(jsonBlockAfter("docs/review-run-format.md", "## 結果ファイルの例"))).toMatchObject({
      ok: true,
      run: {
        guid: "3f2504e0-4f89-41d3-9a0c-0305e82c3301",
        rules: [
          { id: "review-criteria/naming.md", shortDescription: "命名規則" },
          { id: "review-criteria/security/input.md", shortDescription: "入力検証" }
        ],
        criteria: { folder: "", unfinished: ["review-criteria/security/input.md"] },
        targets: [
          { path: "README.md", directory: false },
          { path: "src/app", directory: true }
        ],
        files: ["README.md", "src/app/main.c", "src/app/util.c"]
      }
    })
  })

  it("docs/review-run-format.mdの返信と状態の例を、結果ファイルの例の指摘に置くと、読み手が開ける", () => {
    const parsed = parseSarif(
      withResult(
        jsonBlockAfter("docs/review-run-format.md", "## 結果ファイルの例"),
        jsonBlockAfter("docs/review-run-format.md", "## 返信と状態")
      )
    )

    assert(parsed.ok)

    expect(parsed.run.findings.map((finding) => finding.replies.map((reply) => [reply.id, reply.action]))).toStrictEqual([
      [
        ["9b2d6c1e-3f4a-4b5c-8d6e-7f8091a2b3c4", "complete"],
        ["1c3e5a7b-9d2f-4e6a-b8c0-d2e4f6a8b0c2", "dismiss"]
      ]
    ])
  })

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
})

describe("文書の差分とスキルの例", () => {
  it("docs/review-run-format.mdの差分の例を、読み手が開ける", () => {
    expect(parseSarif(jsonBlockAfter("docs/review-run-format.md", "## 差分のレビュー"))).toMatchObject({
      ok: true,
      run: {
        kind: "diff",
        diff: {
          changes: [
            { status: "added", before: null, after: "src/added.c" },
            { status: "deleted", before: "src/gone.c", after: null },
            { status: "renamed", before: "src/old.c", after: "src/new name.c" },
            { status: "modified", before: "src/util.c", after: "src/util.c" }
          ]
        },
        findings: [
          {
            document: {
              kind: "compared",
              status: "modified",
              before: { path: "src/util.c", contents: "int a;\n" },
              current: { path: "src/util.c", contents: "int b;\n" }
            }
          }
        ]
      }
    })
  })

  it("reviewdesk-recordのSKILL.mdの指摘ファイルの例を、パーサーが受け付ける", () => {
    const example = jsonBlockAfter("skills/reviewdesk-record/SKILL.md", "### 指摘ファイルを作って検証する")

    expect(Result.getOrThrow(parseFindingsFile(example, "findings.json", "paths"))).toMatchObject({
      criterion: { file: "review-criteria/naming.md" },
      findings: [expect.anything(), expect.objectContaining({ fix: { description: "tmpの宣言を消す", lines: [] } })]
    })
  })

  it("reviewdesk-recordのSKILL.mdの変更の一覧の例を、パーサーが受け付ける", () => {
    const example = jsonBlockAfter("skills/reviewdesk-record/SKILL.md", "#### 変更の一覧を書く")

    expect(Result.isSuccess(parseDiffSpec(example, "changes.json"))).toBe(true)
  })
})

describe("文書の修正案の例", () => {
  it("docs/review-run-format.mdの修正案の例を、結果ファイルの例の指摘に置くと、読み手が開ける", () => {
    const parsed = parseSarif(
      withResult(
        jsonBlockAfter("docs/review-run-format.md", "## 結果ファイルの例"),
        jsonBlockAfter("docs/review-run-format.md", "## 修正案")
      )
    )

    assert(parsed.ok)

    expect(parsed.run.findings.map((finding) => finding.fix)).toStrictEqual([
      { description: "役割の分かる名前countにする", lines: ["  int count = 0;", "  return count;"] }
    ])
  })
})
