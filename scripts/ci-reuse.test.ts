import { execFileSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, dirname, join, resolve } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

const SCRIPT = resolve(import.meta.dirname, "ci-reuse.sh")

const CHECKS = ["linux", "e2e", "nix", "runtimes_linux", "windows", "runtimes_windows"]

const GH = `#!/usr/bin/env bash
[ -z "\${BROKEN:-}" ] || exit 1
name="\${2#*name=}"
case ",$PASSED," in *",\${name%%&*},"*) echo "\${name%%&*}" ;; esac
`

let root = ""

const write = async (path: string, contents: string): Promise<void> => {
  await mkdir(dirname(join(root, path)), { recursive: true })
  await writeFile(join(root, path), contents, { mode: 0o755 })
}

const git = (...args: ReadonlyArray<string>): string =>
  execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: join(root, "repo"), encoding: "utf8" })

const decide = (env: Readonly<Record<string, string>> = {}): Readonly<Record<string, string>> => {
  const output = execFileSync("bash", [SCRIPT], {
    cwd: join(root, "repo"),
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${join(root, "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
      GITHUB_REPOSITORY: "o/r",
      PASSED: "",
      ...env
    }
  })

  return Object.fromEntries(
    output
      .trimEnd()
      .split("\n")
      .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)])
  )
}

const marksOf = (decided: Readonly<Record<string, string>>): string => CHECKS.map((check) => decided[`${check}_mark`]).join(",")

const changedBy = async (path: string): Promise<ReadonlyArray<string>> => {
  const before = decide()
  await write(`repo/${path}`, `${path}の新しい中身\n`)
  git("add", "-A")
  git("commit", "-qm", path)
  const after = decide()

  return CHECKS.filter((check) => before[`${check}_mark`] !== after[`${check}_mark`])
}

describe.runIf(process.platform === "linux")("CIの検査の使い回し", () => {
  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), "reviewdesk-ci-reuse-"))
    await write("bin/gh", GH)
    await write("repo/src/core/a.ts", "export {}\n")
    await write("repo/flake.lock", "{}\n")
    git("init", "-q")
    git("add", "-A")
    git("commit", "-qm", "first")
  })

  afterAll(() => rm(root, { recursive: true, force: true }))

  it("印が無ければ全部動かし、同じ中身の印があれば動かさない", () => {
    const first = decide()

    expect(CHECKS.map((check) => first[check])).toStrictEqual(CHECKS.map(() => "true"))

    const again = decide({ PASSED: marksOf(first) })

    expect(CHECKS.map((check) => again[check])).toStrictEqual(CHECKS.map(() => "false"))
  })

  it.each([
    ["手動の実行", { REUSE: "false" }],
    ["印を調べられない時", { BROKEN: "1" }]
  ])("%sは、印があっても全部動かす", (_name, env) => {
    const decided = decide({ PASSED: marksOf(decide()), ...env })

    expect(CHECKS.map((check) => decided[check])).toStrictEqual(CHECKS.map(() => "true"))
  })

  it.each([
    ["src/core/a.ts", ["linux", "e2e", "runtimes_linux", "windows", "runtimes_windows"]],
    ["src/core/a.test.ts", ["linux", "windows"]],
    ["src/layers/vscode/a.ts", ["linux", "e2e", "windows"]],
    ["scripts/runtimes/reviewdesk.ps1", ["linux", "e2e", "runtimes_linux", "windows", "runtimes_windows"]],
    ["scripts/runtimes-launch.test.ts", ["linux", "runtimes_linux", "windows", "runtimes_windows"]],
    ["e2e/history.spec.ts", ["linux", "e2e", "windows"]],
    ['docs/設計 "案".md', ["linux"]],
    ["CHANGELOG.md", ["linux"]],
    ["flake.lock", ["linux", "e2e", "nix", "runtimes_linux", "windows", "runtimes_windows"]],
    [".github/workflows/ci.yml", ["linux", "e2e", "runtimes_linux", "windows", "runtimes_windows"]],
    ["新しい種類のファイル", ["linux", "e2e", "runtimes_linux", "windows", "runtimes_windows"]]
  ])("%sを変えると、結果に届く検査だけを動かし直す", async (path, checks) => {
    expect(await changedBy(path)).toStrictEqual(checks)
  })
})
