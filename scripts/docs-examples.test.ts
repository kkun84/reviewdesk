import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { assert, describe, expect, it } from "vitest"
import { extractCriterion } from "../src/core/front-matter.ts"
import { differingLine, parsePatch } from "../src/core/patch.ts"
import { gitIn, outsideHook } from "./lint/shared/git.ts"
import { useTempDir } from "./lint/shared/temp-dir.ts"

const README = readFileSync(resolve(import.meta.dirname, "../README.md"), "utf8")

const [, CRITERION_EXAMPLE = ""] = /^### 観点ファイルの書き方$.*?^```markdown\n(.*?)\n```$/msu.exec(README) ?? []

const RECORD_SKILL = readFileSync(resolve(import.meta.dirname, "../skills/reviewdesk-record/SKILL.md"), "utf8")

const [DIFF_COMMAND = "", THREE_DOTS = "", UNTRACKED = ""] = Array.from(
  RECORD_SKILL.matchAll(/`(git diff [^`]*|<マージ先>[^`]*|--no-index [^`]*)`/gu),
  ([, code = ""]) => code
)

const compare = (revisions: string): string => DIFF_COMMAND.replace("<変更前> [<変更後>]", revisions)

const DIFFS = [
  ["2つのコミット", compare("main topic")],
  ["ブランチとマージ先", compare(THREE_DOTS.replace("<マージ先>", "main").replace("<ブランチ>", "topic"))],
  ["コミットと作業ツリー", compare("main")]
] as const

const argumentsOf = (command: string): ReadonlyArray<string> => command.replace("git ", "").split(" ")

const USER_SETTINGS = [
  ["color.ui", "always"],
  ["diff.external", "false"],
  ["diff.mnemonicPrefix", "true"],
  ["diff.renames", "false"]
] as const

describe("差分を作るコマンド", () => {
  const dir = useTempDir("reviewdesk-diff-")

  it("コマンドを、reviewdesk-recordのSKILL.mdから取り出せる", () => {
    expect([DIFF_COMMAND, THREE_DOTS, UNTRACKED]).toStrictEqual([
      expect.stringMatching(/^git diff .* <変更前> \[<変更後>\]$/u),
      "<マージ先>...<ブランチ>",
      "--no-index /dev/null <ファイル>"
    ])
  })

  it.each(DIFFS)("%sの差分は、利用者のGitの設定によらず、名前の変更と日本語のパスも読める", (_, command) => {
    const git = gitIn(dir.root())
    const lines = Array.from({ length: 30 }, (_line, at) => `int value${at};`)
    git("init", "--quiet", "--initial-branch=main")
    git("config", "user.name", "tester")
    git("config", "user.email", "tester@example.test")

    dir.write("src/元の 名前.c", `${lines.join("\n")}\n`)
    dir.write("src/main.c", "int main(void) {\n  return 0;\n}\n")
    git("add", "--all")
    git("commit", "--quiet", "--message", "before")
    git("switch", "--quiet", "--create", "topic")
    git("mv", "src/元の 名前.c", "src/新しい 名前.c")
    dir.write("src/新しい 名前.c", `${[...lines, "int added;"].join("\n")}\n`)
    dir.write("src/main.c", "int main(void) {\n  return 1;\n}\n")
    git("commit", "--quiet", "--all", "--message", "after")

    for (const [name, value] of USER_SETTINGS) git("config", name, value)

    const patch = parsePatch(git(...argumentsOf(command)))
    assert(patch.ok)

    expect(Object.fromEntries(patch.changed)).toStrictEqual({ "src/main.c": [2], "src/新しい 名前.c": [31] })
    expect(patch.files.map(({ before, after }) => [before, after])).toStrictEqual([
      ["src/main.c", "src/main.c"],
      ["src/元の 名前.c", "src/新しい 名前.c"]
    ])
    expect(
      patch.files.flatMap(({ before, after, blocks }) => [
        differingLine(blocks.before, git("show", `main:${before}`)),
        differingLine(blocks.after, git("show", `topic:${after}`))
      ])
    ).toStrictEqual([undefined, undefined, undefined, undefined])
  })

  it("未追跡のファイルの差分を足すと、追加したファイルとして読める", () => {
    const git = gitIn(dir.root())
    git("init", "--quiet")
    dir.write("src/未追跡 の.c", "int a;\nint b;\n")

    const added = argumentsOf(compare(UNTRACKED)).map((argument) => argument.replace("<ファイル>", "src/未追跡 の.c"))
    const patch = parsePatch(spawnSync("git", added, { cwd: dir.root(), encoding: "utf8", env: outsideHook() }).stdout)
    assert(patch.ok)

    expect(patch.files.map(({ before, after }) => [before, after])).toStrictEqual([[null, "src/未追跡 の.c"]])
    expect(Object.fromEntries(patch.changed)).toStrictEqual({ "src/未追跡 の.c": [1, 2] })
  })
})

const DECISIONS = readFileSync(resolve(import.meta.dirname, "../docs/decisions.md"), "utf8")

const decidedPaths = [...DECISIONS.matchAll(/^- (`[^:]+`): /gmu)].flatMap(([, subjects = ""]) =>
  Array.from(subjects.matchAll(/`([^`]*[/.][^`]*)`/gu), ([, path = ""]) => path).filter((path) => !path.startsWith("@"))
)

describe("作りの理由", () => {
  it("理由を書いたファイルは、どれも今ある", () => {
    expect(decidedPaths).toContain("playwright.config.ts")
    expect(
      decidedPaths.filter((path) => !existsSync(resolve(import.meta.dirname, "..", path))),
      "docs/decisions.mdの理由が、無いファイルを指しています。移した先に直すか、要らなくなった理由なら消します"
    ).toStrictEqual([])
  })
})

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
