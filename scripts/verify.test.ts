import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const PATH = process.env["PATH"] ?? ""

const FAKE_PNPM = `#!/bin/sh
if [ "$1" = "$CHANGES_FILE_IN" ]; then echo changed > code.txt; fi
[ "$1" != "$FAILS_IN" ]
`

const FAKE_XVFB_RUN = `#!/bin/sh
shift
"$@"
`

const createCommands = (bin: string): void => {
  mkdirSync(bin)

  for (const [name, content] of [
    ["pnpm", FAKE_PNPM],
    ["actionlint", "#!/bin/sh\n"],
    ["shellcheck", "#!/bin/sh\n"],
    ["xvfb-run", FAKE_XVFB_RUN]
  ] as const) {
    writeFileSync(join(bin, name), content, { mode: 0o755 })
  }
}

describe.runIf(process.platform !== "win32")("手元の検査の記録", () => {
  let folder = ""
  let repository = ""

  const env = () => ({
    PATH: `${join(folder, "bin")}${delimiter}${PATH}`,
    VSCODE_EXECUTABLE: "code",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.com",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.com"
  })

  const git = (cwd: string, ...args: ReadonlyArray<string>): string =>
    execFileSync("git", args, { cwd, encoding: "utf8", env: env() }).trim()

  const commitFile = (cwd: string, name: string, content: string): void => {
    writeFileSync(join(cwd, name), content)
    git(cwd, "add", ".")
    git(cwd, "commit", "--quiet", "--message", name)
  }

  const run = (script: string, extra: Readonly<Record<string, string>> = {}): number | null =>
    spawnSync(resolve(import.meta.dirname, script), [], { cwd: repository, env: { ...env(), ...extra } }).status

  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "reviewdesk-verify-"))
    repository = join(folder, "repository")
    createCommands(join(folder, "bin"))

    git(folder, "init", "--quiet", "--initial-branch=main", "origin")
    commitFile(join(folder, "origin"), "code.txt", "1")
    git(folder, "clone", "--quiet", "origin", "repository")
    git(repository, "switch", "--quiet", "--create", "topic")
    commitFile(repository, "topic.txt", "1")
  })

  afterEach(() => {
    rmSync(folder, { recursive: true, force: true })
  })

  it("検査を全部通すまで記録は無く、通すと、中身を変えずに記録が付く", () => {
    const tree = git(repository, "rev-parse", "HEAD^{tree}")

    expect(run("verified.sh")).toBe(1)
    expect(run("verify.sh")).toBe(0)
    expect(run("verified.sh")).toBe(0)
    expect(git(repository, "rev-parse", "HEAD^{tree}")).toBe(tree)
  })

  it("記録の後に中身を変えると、記録は無効になり、検査し直すと戻る", () => {
    run("verify.sh")
    commitFile(repository, "topic.txt", "2")

    expect(run("verified.sh")).toBe(1)
    expect(run("verify.sh")).toBe(0)
    expect(run("verified.sh")).toBe(0)
  })

  it("記録のコミットの中身を、後から書き換えても、記録は無効になる", () => {
    run("verify.sh")
    writeFileSync(join(repository, "topic.txt"), "2")
    git(repository, "commit", "--quiet", "--all", "--amend", "--no-edit")

    expect(run("verified.sh")).toBe(1)
  })

  it.each([
    ["E2EのVS Codeが決まっていない時", { VSCODE_EXECUTABLE: "" }],
    ["pnpm checkが落ちた時", { FAILS_IN: "check" }],
    ["E2Eが落ちた時", { FAILS_IN: "test:e2e" }],
    ["検査の間にファイルが変わった時", { CHANGES_FILE_IN: "check" }]
  ])("%sは、記録を付けない", (_, extra) => {
    expect(run("verify.sh", extra)).toBe(1)
    expect(run("verified.sh")).toBe(1)
  })

  it("コミットしていない変更がある時は、検査を始めない", () => {
    writeFileSync(join(repository, "new.txt"), "1")

    expect(run("verify.sh")).toBe(1)
  })

  it("最新のmainが入っていない時は、検査を始めず、取り込むと通る", () => {
    commitFile(join(folder, "origin"), "main.txt", "1")

    expect(run("verify.sh")).toBe(1)

    git(repository, "pull", "--quiet", "--no-rebase", "--no-edit", "origin", "main")

    expect(run("verify.sh")).toBe(0)
  })
})
