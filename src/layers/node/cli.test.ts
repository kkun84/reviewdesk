import { access, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { afterEach, assert, beforeEach, describe, expect, it } from "vitest"
import { ACTION_STATES, responseErrorMessage } from "../../core/finding-response.ts"
import { parseSarif } from "../../core/parse-run.ts"
import { renderSarif } from "../../core/review-run.ts"
import {
  ALLOWED_CASES,
  labeled,
  REFUSED_CASES,
  RESPONSE_AUTHORS,
  RESPONSE_TEXT,
  sarifInState,
  stateAfter,
  type ResponseCase
} from "../test/response-matrix.ts"
import { findingGuid, sampleRun } from "../test/runs.ts"
import { main } from "./cli.ts"

let root = ""

const exists = (path: string): Promise<boolean> =>
  access(path).then(
    () => true,
    () => false
  )

const write = async (files: Readonly<Record<string, string | Uint8Array>>): Promise<void> => {
  await Promise.all(
    Object.entries(files).map(async ([path, content]) => {
      await mkdir(dirname(join(root, path)), { recursive: true })
      await writeFile(join(root, path), content)
    })
  )
}

const contentsIn = async (folder: string): Promise<ReadonlyMap<string, string>> => {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true })
  const files = entries.filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name))
  const folders = entries.filter((entry) => entry.isDirectory()).map((entry) => join(entry.parentPath, entry.name))

  return new Map([
    ...folders.map((path) => [path, "フォルダ"] as const),
    ...(await Promise.all(files.map(async (path) => [path, await readFile(path, "utf8")] as const)))
  ])
}

const rulesOf = async (resultFile: string): Promise<ReadonlyArray<string>> => {
  const parsed = parseSarif(await readFile(join(root, resultFile), "utf8"))
  assert(parsed.ok)

  return parsed.run.rules.map((rule) => rule.id)
}

const cli = (...argv: ReadonlyArray<string>) => main(argv, root, "0.0.0")

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "reviewdesk-cli-"))
  await write({ "rc/naming.md": "---\nshortDescription: 命名\nfullDescription: 名前を見る。\n---\n# 命名\n", "src/a.c": "int a;\n" })
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("main", () => {
  it("位置引数や引数の誤りを、全てJSONのok: falseと終了コード2で返す", async () => {
    const cases = [
      ["validate", "--bogus"],
      ["validate", "src"],
      ["validate"],
      ["validate", "--target", "src", "--diff", "d.patch", "--changes", "c.json"],
      ["validate", "--diff", "d.patch"],
      ["validate", "--target", "src", "--history", ".review-history"],
      ["save"],
      ["save", "src"],
      ["save", "--target", "src"],
      ["save", "--findings", "f.json"],
      ["save", "--diff", "d.patch", "--findings", "f.json"],
      ["nope"],
      ["review-board", "--review-request", "5", "--result", "r.sarif"],
      ["review-board", "--server", "rb.example.com", "--review-request", "5", "--result", "r.sarif"],
      ["review-board", "--server", "https://rb.example.com", "--review-request", "05", "--result", "r.sarif"],
      ["review-board", "--server", "https://rb.example.com", "--review-request", "5"],
      ["findings"],
      ["findings", "a.sarif"],
      ["findings", "--result", "a.sarif", "--history", "h"],
      ["reply", "--finding", "g", "--author", "a", "--message", "m"],
      ["reply", "--result", "r.sarif", "--author", "a", "--message", "m"],
      ["reply", "--result", "r.sarif", "--finding", "g", "--message", "m"],
      ["reply", "--result", "r.sarif", "--finding", "g", "--author", "a", "--state", "done", "--message", "m"],
      ["reply", "--result", "r.sarif", "--finding", "g", "--author", "a"]
    ]

    const results = await Promise.all(cases.map((argv) => cli(...argv)))

    for (const result of results) {
      expect(result.exitCode).toBe(2)
      expect(result.output).toMatchObject({ ok: false })
      expect(JSON.stringify(result.output)).toContain("使い方:")
    }
  })

  it("ワークスペース全体(.)を観点なしでレビューした実行を保存し、読み手が読める", async () => {
    await write({
      ".review-history/20261210-000000-0000.reviewdesk.sarif": "{}",
      "findings.json": JSON.stringify({ findings: [{ file: "src/a.c", startLine: 1, message: "m" }] })
    })

    const before = await contentsIn(root)
    expect(await cli("validate", "--target", ".", "--findings", "findings.json")).toMatchObject({ exitCode: 0 })
    expect(await contentsIn(root)).toStrictEqual(before)
    const saved = await cli("save", "--target", ".", "--findings", "findings.json")
    expect(saved).toMatchObject({ exitCode: 0, output: { ok: true, successful: true, findings: 1 } })
    assert("resultFile" in saved.output)
    expect(saved.output.resultFile).toMatch(/^\.review-history\/\d{8}-\d{6}-[0-9a-f]{4}\.reviewdesk\.sarif$/u)
    const file = join(root, saved.output.resultFile)
    const contents = await readFile(file, "utf8")
    expect(parseSarif(contents).ok).toBe(true)
    expect(await contentsIn(root)).toStrictEqual(new Map([...before, [file, contents]]))
  })
})

describe("mainの差分", () => {
  it("差分では、validateで変更された行の外への指摘を見つけ、リビジョンともフォルダとも比べられる", async () => {
    const tempWork = await mkdtemp(join(tmpdir(), "reviewdesk-diff-"))

    try {
      await write({ "src/b.c": "one\nTWO\nthree\n" })
      await mkdir(join(tempWork, "before"))
      await writeFile(join(tempWork, "before/a.c"), "int b;\n")
      await writeFile(join(tempWork, "before/b.c"), "one\ntwo\nthree\n")
      const diffFile = join(tempWork, "diff.patch")
      const changesFile = join(tempWork, "changes.json")
      const findingsFile = join(tempWork, "findings.json")

      await writeFile(
        diffFile,
        [
          "--- a.c",
          "+++ a.c",
          "@@ -1 +1 @@",
          "-int b;",
          "+int a;",
          "--- b.c",
          "+++ b.c",
          "@@ -1,3 +1,3 @@",
          " one",
          "-two",
          "+TWO",
          " three",
          ""
        ].join("\n")
      )
      await writeFile(
        changesFile,
        JSON.stringify({
          before: { repositoryUri: "https://github.com/example/app.git", revisionId: "a1b2c3d", label: "main" },
          after: { folder: "src", label: "作業ツリー" },
          changes: [
            { status: "modified", before: "a.c", after: "a.c" },
            { status: "modified", before: "b.c", after: "b.c" }
          ]
        })
      )

      const diffArgs = ["--diff", diffFile, "--changes", changesFile, "--before-dir", join(tempWork, "before")]
      expect(await cli("validate", ...diffArgs)).toStrictEqual({ exitCode: 0, output: { ok: true, findings: 0 } })

      await writeFile(
        findingsFile,
        JSON.stringify({ criterion: { file: "rc/naming.md" }, findings: [{ file: "b.c", startLine: 1, endLine: 2, message: "m" }] })
      )
      const rejected = await cli("validate", ...diffArgs, "--findings", findingsFile)
      expect(rejected).toMatchObject({ exitCode: 1, output: { ok: false } })
      expect(JSON.stringify(rejected.output)).toContain("b.cの1行目は変更された行ではありません。b.cで変更された行は2行目です")

      await writeFile(
        findingsFile,
        JSON.stringify({ criterion: { file: "rc/naming.md" }, findings: [{ file: "a.c", startLine: 1, message: "m" }] })
      )
      expect(await cli("validate", ...diffArgs, "--findings", findingsFile)).toStrictEqual({
        exitCode: 0,
        output: { ok: true, findings: 1 }
      })

      const saved = await cli("save", ...diffArgs, "--findings", findingsFile)
      expect(saved).toMatchObject({ exitCode: 0, output: { ok: true, findings: 1 } })
      assert("resultFile" in saved.output)
      const parsed = parseSarif(await readFile(join(root, saved.output.resultFile), "utf8"))
      assert(parsed.ok)
      expect(parsed.run.artifacts.map((artifact) => [artifact.side, artifact.path, artifact.contents])).toStrictEqual([
        ["after", "a.c", "int a;\n"],
        ["before", "a.c", "int b;\n"]
      ])
    } finally {
      await rm(tempWork, { recursive: true, force: true })
    }
  })
})

describe("mainの絶対パスと境界", () => {
  it("ワークスペース内の絶対パスは相対パスに直し、外の絶対パスやフォルダへの指摘は拒む", async () => {
    await write({
      "bad.json": JSON.stringify({ findings: [{ file: "src", startLine: 1, message: "m" }] }),
      "ok.json": JSON.stringify({ findings: [{ file: "src/a.c", startLine: 1, message: "m" }] })
    })

    const outside = await cli("validate", "--target", tmpdir())
    expect(outside).toMatchObject({ exitCode: 1, output: { ok: false } })
    expect(JSON.stringify(outside.output)).toContain("ワークスペース内の相対パスで指定してください")

    const folderFinding = await cli("save", "--target", join(root, "src"), "--findings", "bad.json")
    expect(folderFinding).toMatchObject({ exitCode: 1, output: { ok: false } })
    expect(JSON.stringify(folderFinding.output)).toContain("ワークスペースのsrcをファイルとして読み込めません")

    const saved = await cli("save", "--target", join(root, "src"), "--findings", "ok.json")
    expect(saved).toMatchObject({ exitCode: 0, output: { ok: true, findings: 1 } })
  })
})

describe("mainの別のドライブと、ドライブ文字の大文字と小文字", () => {
  it("別のドライブの結果ファイルは、読まずに拒む", async () => {
    const file = "Q:/r.sarif"

    const refusal = {
      exitCode: 1,
      output: { ok: false, error: `${file}を読み書きできません: ワークスペース内を指す相対パスではありません` }
    }

    expect(await cli("findings", "--result", file)).toStrictEqual(refusal)
    expect(await cli("reply", "--result", file, "--finding", "g", "--author", "a", "--message", "m")).toStrictEqual(refusal)
  })

  it.each([(path: string) => path.toUpperCase(), (path: string) => path.toLowerCase()])(
    "ワークスペースの中の観点ファイルは、ドライブ文字の大文字と小文字によらず相対パスで残す",
    async (changeCase) => {
      const file = join(root, "rc/naming.md").replace(/^[A-Za-z]:/u, changeCase)
      await write({ "f.json": JSON.stringify({ criterion: { file }, findings: [] }) })
      const saved = await cli("save", "--target", "src", "--findings", "f.json")
      assert("resultFile" in saved.output)

      expect(await rulesOf(saved.output.resultFile)).toStrictEqual(["rc/naming.md"])
    }
  )
})

describe("mainの観点ファイルの、リンクを通る書き方", () => {
  it.each([
    ["ワークスペースの実際の場所", "repo/rc/r.md", "rc/r.md"],
    ["ワークスペースの中を指す、外のリンク", "entrance/r.md", "rc/r.md"],
    ["ワークスペースの中にある、外を指すリンク", "linked/out/r.md", "out/r.md"]
  ])("%sからの絶対パスを、相対パスで残す", async (_label, path, expected) => {
    await write({ "repo/rc/r.md": "# r\n", "outside/r.md": "# r\n", "repo/a.c": "x" })
    await symlink(join(root, "repo"), join(root, "linked"), "junction")
    await symlink(join(root, "repo/rc"), join(root, "entrance"), "junction")
    await symlink(join(root, "outside"), join(root, "repo/out"), "junction")
    const saved = await main(["save", "--target", "a.c", "--unfinished-criterion", join(root, path)], join(root, "linked"), "0.0.0")
    assert("resultFile" in saved.output)

    expect(await rulesOf(join("repo", saved.output.resultFile))).toStrictEqual([expected])
  })
})

describe("mainのfindingsとreply", () => {
  const HISTORY = ".review-history/20261213-073503-e688.reviewdesk.sarif"
  const guid = findingGuid(0)

  it("replyでエージェントとして書いた状態と返信を、findingsで読める", async () => {
    await write({ [HISTORY]: renderSarif(sampleRun) })

    const before = await cli("findings", "--result", HISTORY)

    const replied = await cli(
      "reply",
      "--result",
      join(root, HISTORY),
      "--finding",
      guid,
      "--author",
      "Copilot",
      "--state",
      "completed",
      "--message",
      "直した。"
    )

    const after = await cli("findings", "--result", HISTORY)

    expect(before).toMatchObject({ exitCode: 0, output: { ok: true, resultFile: HISTORY, open: 1, findings: [{ guid, state: "open" }] } })
    expect(replied).toMatchObject({
      exitCode: 0,
      output: {
        ok: true,
        resultFile: HISTORY,
        open: 0,
        guid,
        reply: { author: { name: "Copilot", kind: "agent" }, message: { text: "直した。" }, state: "completed" }
      }
    })
    expect(after).toMatchObject({
      exitCode: 0,
      output: {
        open: 0,
        findings: [
          {
            state: "completed",
            requiresAction: false,
            replies: [{ author: { name: "Copilot", kind: "agent" }, message: { text: "直した。" }, state: "completed" }]
          }
        ]
      }
    })
    expect(await exists(join(root, `${HISTORY}.tmp`))).toBe(false)
  })

  it("書けない返信と読めない結果ファイルは、終了コード1で理由を返す", async () => {
    await write({ [HISTORY]: renderSarif(sampleRun), "broken.sarif": "{" })

    const results = await Promise.all([
      cli("reply", "--result", HISTORY, "--finding", findingGuid(3), "--author", "a", "--message", "m"),
      cli("findings", "--result", "broken.sarif")
    ])

    expect(results.map(({ exitCode }) => exitCode)).toStrictEqual([1, 1])
    expect(JSON.stringify(results[0].output)).toBe(
      JSON.stringify({ ok: false, error: `${HISTORY}に返信を書き込めません: guid: 結果ファイルにこの指摘がありません(${findingGuid(3)})` })
    )
    expect(JSON.stringify(results[1].output)).toContain("broken.sarifを結果ファイルとして読み込めません: ")
  })
})

const RESPONSE_HISTORY = ".review-history/20261213-073503-e688.reviewdesk.sarif"

const AGENT_ALLOWED = ALLOWED_CASES.filter(({ kind }) => kind === "agent")
const AGENT_REFUSED = REFUSED_CASES.filter(({ kind }) => kind === "agent")

const replyArgs = ({ kind, action }: ResponseCase): ReadonlyArray<string> => [
  "reply",
  "--result",
  RESPONSE_HISTORY,
  "--finding",
  findingGuid(0),
  "--author",
  RESPONSE_AUTHORS[kind].name,
  ...(ACTION_STATES[action] === undefined ? [] : ["--state", ACTION_STATES[action]]),
  "--message",
  RESPONSE_TEXT
]

describe("mainのreplyとエージェントの対応の許可の表", () => {
  it.each(labeled(AGENT_ALLOWED))("%sは、許されるので書き、指摘をその返信の状態にする", async (_label, responseCase) => {
    await write({ [RESPONSE_HISTORY]: sarifInState(responseCase.state) })

    const replied = await cli(...replyArgs(responseCase))
    const after = await cli("findings", "--result", RESPONSE_HISTORY)

    expect(replied.exitCode).toBe(0)
    expect(after.output).toMatchObject({ findings: [{ state: stateAfter(responseCase) }] })
  })

  it.each(labeled(AGENT_REFUSED))("%sは、許されないので終了コード1で理由を返し、結果ファイルを変えない", async (_label, responseCase) => {
    await write({ [RESPONSE_HISTORY]: sarifInState(responseCase.state) })

    const replied = await cli(...replyArgs(responseCase))

    expect(replied).toStrictEqual({
      exitCode: 1,
      output: { ok: false, error: `${RESPONSE_HISTORY}に返信を書き込めません: ${responseErrorMessage(responseCase.expected)}` }
    })
    expect(await readFile(join(root, RESPONSE_HISTORY), "utf8")).toBe(sarifInState(responseCase.state))
  })
})
