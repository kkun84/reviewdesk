import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { assert, describe, expect, it } from "vitest"
import { extractCriterion } from "../src/core/front-matter.ts"
import { differingLine, parsePatch } from "../src/core/patch.ts"
import { gitIn } from "./lint/shared/git.ts"
import { useTempDir } from "./lint/shared/temp-dir.ts"

const README = readFileSync(resolve(import.meta.dirname, "../README.md"), "utf8")

const [, CRITERION_EXAMPLE = ""] = /^### 観点ファイルの書き方$.*?^```markdown\n(.*?)\n```$/msu.exec(README) ?? []

const RECORD_SKILL = readFileSync(resolve(import.meta.dirname, "../skills/reviewdesk-record/SKILL.md"), "utf8")

const DIFF_COMMANDS = [...RECORD_SKILL.matchAll(/^\| (Git[^|]*?) *\| `git (diff [^`]*)`/gmu)].map(
  ([, compared = "", command = ""]) => [compared, command] as const
)

const argumentsOf = (command: string): ReadonlyArray<string> =>
  command.replace("<マージ先>...<ブランチ>", "main...topic").replace("<変更前>", "main").replace("<変更後>", "topic").split(" ")

const USER_SETTINGS = [
  ["color.ui", "always"],
  ["diff.external", "false"],
  ["diff.mnemonicPrefix", "true"],
  ["diff.renames", "false"]
] as const

describe("差分を作るコマンド", () => {
  const dir = useTempDir("reviewdesk-diff-")

  it("GitのコマンドをSKILL.mdの表から取り出せる", () => {
    expect(DIFF_COMMANDS.map(([compared]) => compared)).toStrictEqual([
      "Gitのブランチとマージ先",
      "Gitの2つのコミット",
      "Gitのコミットと作業ツリー"
    ])
  })

  it.each(DIFF_COMMANDS)("%sの差分は、利用者のGitの設定によらず、名前の変更と日本語のパスも読める", (_, command) => {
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
