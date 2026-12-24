import { beforeEach, describe, expect, it } from "vitest"
import { FORMAT_VERSION } from "../../../src/core/review-run.ts"
import { gitIn } from "../shared/git.ts"
import { useTempDir } from "../shared/temp-dir.ts"
import { run } from "./cli.ts"

const dir = useTempDir("lint-changelog-")

const git = (...args: ReadonlyArray<string>): string =>
  gitIn(dir.root())("-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args)

const commit = (...message: ReadonlyArray<string>): void => {
  git("add", "--all")
  git("commit", "--quiet", ...message.flatMap((paragraph) => ["--message", paragraph]))
}

const LINKED = "- 一つ目([#1](https://github.com/kkun84/reviewdesk/pull/1))"

const writeChangelog = (...entries: ReadonlyArray<string>): string =>
  dir.write("CHANGELOG.md", ["# Changelog", "", "## [Unreleased]", "", "### Added", "", ...entries, ""].join("\n"))

const manifest = (vscode: string, commands: ReadonlyArray<string> = [], lint = ""): string =>
  JSON.stringify({ contributes: { commands }, engines: { vscode }, scripts: { lint } })

const runModel = (version: number): string => `export const FORMAT_VERSION = ${version}\n`

const PULL_REQUEST = "https://github.com/kkun84/reviewdesk/pull/7"

beforeEach(() => {
  writeChangelog(LINKED)
  dir.write("package.nls.json", "{}")
  dir.write("package.json", manifest("^1.150.0"))
  dir.write("src/core/review-run.ts", runModel(FORMAT_VERSION))
  git("init", "--quiet", "--initial-branch", "main")
  commit("最初")
  git("update-ref", "refs/remotes/origin/main", "HEAD")
})

describe("新しい項目の要る変更", () => {
  it("利用者に見えるファイルが変わっていなければ、通す", () => {
    dir.write("src/core/fix.ts")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it.each([
    [
      "未コミットの変更",
      () => {
        dir.write("package.nls.json", '{"a": "b"}')
      }
    ],
    [
      "Gitに足していないファイル",
      () => {
        dir.write("l10n/bundle.l10n.fr.json", "{}")
      }
    ],
    [
      "コミットした変更",
      () => {
        dir.write("package.nls.json", '{"a": "b"}')
        commit("文言を変える")
      }
    ]
  ])("利用者に見える%sがあり、新しい項目が無ければ、直し方を示して失敗にする", (_name, change) => {
    change()
    const { output, exitCode } = run(dir.root())

    expect(exitCode).toBe(1)
    expect(output).toMatch(/新しい項目がありません: (?:package\.nls\.json|l10n\/bundle\.l10n\.fr\.json)\n/u)
    expect(output).toContain("Changelog: none")
  })

  it("新しい項目を足すか、項目を書き直せば通す", () => {
    dir.write("package.nls.json", '{"a": "b"}')
    writeChangelog(LINKED, "- 二つ目")
    expect(run(dir.root()).exitCode).toBe(0)
    writeChangelog("- 書き直した一つ目")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it("項目を消しただけでは通さない", () => {
    dir.write("package.nls.json", '{"a": "b"}')
    writeChangelog()
    expect(run(dir.root()).exitCode).toBe(1)
  })
})

describe("Changelog: none", () => {
  it("トレーラーのChangelog: noneのあるコミットが変えたファイルには、項目を求めない", () => {
    dir.write("package.nls.json", '{"a": "b"}')
    commit("字下げを直す", "Changelog: none\nCo-Authored-By: b <b@example.com>")
    dir.write("src/core/fix.ts")
    commit("次")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it.each([
    [
      "行の無いコミットの変更",
      () => {
        dir.write("l10n/bundle.l10n.fr.json", "{}")
        commit("次")
      },
      "l10n/bundle.l10n.fr.json"
    ],
    [
      "行の無いコミットで同じファイルにした変更",
      () => {
        dir.write("package.nls.json", '{"a": "c"}')
        commit("次")
      },
      "package.nls.json"
    ],
    [
      "未コミットの変更",
      () => {
        dir.write("l10n/bundle.l10n.fr.json", "{}")
      },
      "l10n/bundle.l10n.fr.json"
    ]
  ])("Changelog: noneのコミットがあっても、%sには項目を求める", (_name, change, file) => {
    dir.write("package.nls.json", '{"a": "b"}')
    commit("字下げを直す", "Changelog: none")
    change()
    expect(run(dir.root()).output).toContain(`新しい項目がありません: ${file}\n`)
  })

  it("行の無いコミットが同じファイルの利用者に見えない所だけを変えた時は、項目を求めない", () => {
    dir.write("package.json", manifest("^1.150.0", ["open"]))
    commit("コマンドを並べ替える", "Changelog: none")
    dir.write("package.json", manifest("^1.150.0", ["open"], "oxlint"))
    commit("検査を足す")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it("mainも変えたファイルを、CIのマージコミットのせいで止めない", () => {
    dir.write("package.nls.json", '{\n"a": "b",\n\n\n\n\n\n"c": "d"\n}')
    commit("元の形")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("checkout", "--quiet", "-b", "work")
    dir.write("package.nls.json", '{\n"a":  "b",\n\n\n\n\n\n"c": "d"\n}')
    commit("字下げを直す", "Changelog: none")
    git("checkout", "--quiet", "main")
    dir.write("package.nls.json", '{\n"a": "b",\n\n\n\n\n\n"c": "e"\n}')
    commit("mainの変更")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("merge", "--quiet", "--no-ff", "--message", "Merge work into main", "work")
    expect(run(dir.root(), PULL_REQUEST).exitCode).toBe(0)
  })

  it("マージコミットの中で足した変更には、項目を求める", () => {
    git("checkout", "--quiet", "-b", "work")
    dir.write("src/core/fix.ts")
    commit("中だけの変更", "Changelog: none")
    git("checkout", "--quiet", "main")
    dir.write("src/core/other.ts")
    commit("mainの変更")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    git("checkout", "--quiet", "work")
    git("merge", "--quiet", "--no-commit", "--no-ff", "main")
    dir.write("package.nls.json", '{"a": "b"}')
    commit("mainを取り込む")
    expect(run(dir.root()).output).toContain("新しい項目がありません: package.nls.json\n")
  })

  it("本文で触れただけのChangelog: noneでは通さない", () => {
    dir.write("package.nls.json", '{"a": "b"}')
    commit("字下げを直す", "Changelog: noneは付けない", "理由は別に書く")
    expect(run(dir.root()).exitCode).toBe(1)
  })
})

describe("互換性の無い変更", () => {
  it.each([
    ["engines.vscode(^1.150.0から^1.151.0)", "package.json", manifest("^1.151.0")],
    [`FORMAT_VERSION(${FORMAT_VERSION}から${FORMAT_VERSION + 1})`, "src/core/review-run.ts", runModel(FORMAT_VERSION + 1)]
  ])("%sの変更は、増えた項目のどれかが**Breaking:**で始まるまで失敗にする", (change, path, content) => {
    dir.write(path, content)
    commit("新しくする", "Changelog: none")
    writeChangelog(LINKED, "- 新しくする")
    const { output, exitCode } = run(dir.root())

    expect(exitCode).toBe(1)
    expect(output).toContain(`どれも**Breaking:**で始まりません: ${change}\n`)
    writeChangelog(LINKED, "- 二つ目", "- **Breaking:** 新しくする")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it("値を宣言するファイルを移しただけなら、互換性の無い変更とみなさない", () => {
    git("mv", "src/core/review-run.ts", "src/core/run-model.ts")
    commit("名前を変える", "Changelog: none")
    expect(run(dir.root()).exitCode).toBe(0)
  })

  it("前からある**Breaking:**の項目では、互換性の無い変更を通さない", () => {
    writeChangelog("- **Breaking:** 前の変更")
    commit("前の変更")
    git("update-ref", "refs/remotes/origin/main", "HEAD")
    dir.write("package.json", manifest("^1.151.0"))
    writeChangelog("- **Breaking:** 前の変更", "- 新しくする")
    expect(run(dir.root()).exitCode).toBe(1)
  })
})

describe("項目のリンク", () => {
  it("リンクの無い項目は、プルリクエストでは足すリンクを示して失敗にし、番号が分からない時は件数だけを知らせる", () => {
    writeChangelog(LINKED, "- 二つ目")
    const local = run(dir.root())

    expect(local.exitCode).toBe(0)
    expect(local.output).toContain("リンクの無い項目が1件あります。プルリクエストを作ったら、")

    const { output, exitCode } = run(dir.root(), PULL_REQUEST)

    expect(exitCode).toBe(1)
    expect(output).toContain("リンクがありません: 二つ目\n")
    expect(output).toContain(`([#7](${PULL_REQUEST}))`)
  })

  it("リンクの無い項目が無ければ、件数を知らせない", () => {
    expect(run(dir.root())).toStrictEqual({ output: "changelog: no violations found\n", exitCode: 0 })
  })
})

describe("分岐点", () => {
  it("origin/mainとの分岐点が手元の履歴に無ければ、履歴の取り方を示して失敗にする", () => {
    git("update-ref", "refs/remotes/origin/main", git("commit-tree", "HEAD^{tree}", "-m", "分岐点の無い履歴").trim())
    const { output, exitCode } = run(dir.root())

    expect(exitCode).toBe(1)
    expect(output).toContain("git fetch --unshallow")
  })

  it("origin/mainが無ければ、飛ばしたと書いて通す", () => {
    dir.write("package.nls.json", '{"a": "b"}')
    git("update-ref", "-d", "refs/remotes/origin/main")
    expect(run(dir.root())).toStrictEqual({ output: "changelog: skipped, because origin/main is not fetched\n", exitCode: 0 })
  })
})
