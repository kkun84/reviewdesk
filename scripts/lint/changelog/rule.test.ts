import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"
import { FORMAT_VERSION } from "../../../src/core/review-run.ts"
import { gitIn } from "../shared/git.ts"
import { changesUserFacing, incompatibleChange, USER_FACING_FILES } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")

const same = { before: () => "", after: () => "" }

const versions = (before: string, after: string) => ({ before: () => before, after: () => after })

const manifest = (commands: ReadonlyArray<string>, vscode: string, rest: string): string =>
  JSON.stringify({ contributes: { commands }, engines: { node: rest, vscode }, scripts: { lint: rest } })

const action = (input: string, output: string, uses: string, run: string): string =>
  JSON.stringify({ inputs: { [input]: {} }, outputs: { [output]: {} }, runs: { steps: [{ uses }, { run }] } })

describe("changesUserFacing", () => {
  it.each([
    "package.nls.json",
    "package.nls.ja.json",
    "l10n/bundle.l10n.ja.json",
    "skills/swarm-review/SKILL.md",
    "skills/reviewdesk-record/schemas/findings.schema.json",
    "scripts/runtimes/reviewdesk.py",
    "src/entrypoints/web/viewer.html",
    "src/entrypoints/extension/commands.ts",
    "src/layers/web/viewer/header.ts",
    "src/layers/vscode/viewer/history-tree.ts",
    "src/layers/node/cli-command.ts",
    "src/layers/node/cli-result.ts",
    "src/layers/node/run-commands.ts",
    "src/core/review-run.ts"
  ])("%sの変更は、利用者に見える", (path) => {
    expect(changesUserFacing(path, same)).toBe(true)
  })

  it.each([
    "src/layers/node/cli-contract.test.ts",
    "src/layers/web/viewer/viewer.test.ts",
    "src/layers/web/viewer/testing/scenes.ts",
    "src/layers/test/runs.ts",
    "src/layers/node/file-store.ts",
    "src/core/fix.ts",
    "src/core/samples/fixes.reviewdesk.sarif",
    "src/services/record-run.ts",
    "README.md",
    "scripts/build.ts",
    "scripts/runtimes-contract/cases.ts",
    "pnpm-lock.yaml"
  ])("%sの変更だけでは、利用者に見えるとは言えない", (path) => {
    expect(changesUserFacing(path, same)).toBe(false)
  })

  it.each(USER_FACING_FILES.map((pattern) => [pattern.source, pattern] as const))("%sに当たるファイルがある", (_source, pattern) => {
    const files = gitIn(REPO_ROOT)("ls-files", "-z").split("\0")

    expect(
      files.some((path) => pattern.test(path)),
      "どのファイルにも当たらないので、移した先の変更を見逃します。scripts/lint/changelog/rule.tsのパターンを、今の場所に合わせるか消してください"
    ).toBe(true)
  })

  it("package.jsonは、画面に足すものか、対応するVS Codeのバージョンの変更だけを見る", () => {
    const before = manifest(["open"], "^1.150.0", "1")

    expect(changesUserFacing("package.json", versions(before, manifest(["open"], "^1.150.0", "2")))).toBe(false)
    expect(changesUserFacing("package.json", versions(before, manifest(["open", "copy"], "^1.150.0", "1")))).toBe(true)
    expect(changesUserFacing("package.json", versions(before, manifest(["open"], "^1.151.0", "1")))).toBe(true)
  })

  it("action.ymlは、固定したActionのバージョンだけの更新を除いて見る", () => {
    const before = action("model", "result", "actions/setup-node@1", "a")

    expect(changesUserFacing("action.yml", versions(before, action("model", "result", "actions/setup-node@2", "a")))).toBe(false)
    expect(changesUserFacing("action.yml", versions(before, action("model", "result", "actions/setup-python@1", "a")))).toBe(true)
    expect(changesUserFacing("action.yml", versions(before, action("model", "result", "actions/setup-node@1", "b")))).toBe(true)
    expect(changesUserFacing("action.yml", versions(before, action("effort", "result", "actions/setup-node@1", "a")))).toBe(true)
    expect(changesUserFacing("action.yml", versions(before, action("model", "file", "actions/setup-node@1", "a")))).toBe(true)
  })
})

describe("incompatibleChange", () => {
  it("今のFORMAT_VERSIONの宣言から値を読み、変わったら前後の値を返す", () => {
    const current = readFileSync(resolve(REPO_ROOT, "src/core/review-run.ts"), "utf8")
    const next = current.replace(`FORMAT_VERSION = ${FORMAT_VERSION}`, `FORMAT_VERSION = ${FORMAT_VERSION + 1}`)

    expect(incompatibleChange("src/core/review-run.ts", versions(current, next))).toBe(
      `FORMAT_VERSION(${FORMAT_VERSION}から${FORMAT_VERSION + 1})`
    )
  })

  it("値が同じ変更と、比べる値の無いファイルの変更では、何も返さない", () => {
    const before = manifest(["open"], "^1.150.0", "1")

    expect(incompatibleChange("package.json", versions(before, manifest(["copy"], "^1.150.0", "2")))).toBeUndefined()
    expect(incompatibleChange("src/core/fix.ts", versions("a", "b"))).toBeUndefined()
  })

  it("engines.vscodeの下限は、上げた時だけ互換性の無い変更とみなす", () => {
    const [older, newer] = [manifest([], "^1.99.0", "1"), manifest([], "^1.150.0", "1")]

    expect(incompatibleChange("package.json", versions(older, newer))).toBe("engines.vscode(^1.99.0から^1.150.0)")
    expect(incompatibleChange("package.json", versions(newer, older))).toBeUndefined()
  })
})
