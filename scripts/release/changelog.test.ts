import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { formatNotes, newChanges, parseChangelog, unlinkedEntries } from "./changelog.ts"

const changelog = (...lines: ReadonlyArray<string>) => ["# Changelog", "", ...lines, ""].join("\n")

describe("CHANGELOG.mdを読む", () => {
  it("Unreleasedの節の項目を種類ごとに読む", () => {
    const parsed = parseChangelog(
      changelog(
        "このプロジェクトの変更を書く。",
        "",
        "## [Unreleased]",
        "",
        "### Added",
        "",
        "- 履歴のビュー",
        "- 設定のボタン",
        "",
        "### Fixed",
        "",
        "- 読み込めない時の表示",
        "",
        "## [0.2.0] - 2027-01-10",
        "",
        "### Added",
        "",
        "- 安定版に入った機能",
        "",
        "[Unreleased]: https://github.com/kkun84/reviewdesk/compare/v0.2.0...HEAD"
      )
    )

    expect(parsed).toStrictEqual({
      problems: [],
      unreleased: [
        { type: "Added", entries: ["履歴のビュー", "設定のボタン"] },
        { type: "Fixed", entries: ["読み込めない時の表示"] }
      ]
    })
  })

  it("Windowsの改行でも読める", () => {
    expect(parseChangelog("# Changelog\r\n\r\n## [Unreleased]\r\n\r\n### Added\r\n\r\n- 機能\r\n").unreleased).toStrictEqual([
      { type: "Added", entries: ["機能"] }
    ])
  })

  it.each([
    ["見出しが違う", "# 変更履歴\n\n## [Unreleased]\n", "1行目は「# Changelog」にします"],
    ["Unreleasedが無い", changelog("文だけ"), "「## [Unreleased]」の節がありません"],
    ["Unreleasedが最初ではない", changelog("## [0.2.0] - 2027-01-10", "## [Unreleased]"), "最初の節は「## [Unreleased]」にします"],
    ["リリースの見出しの形が違う", changelog("## [Unreleased]", "## 0.2.0"), "「## [x.y.z] - YYYY-MM-DD」の形"],
    ["Keep a Changelogに無い種類", changelog("## [Unreleased]", "### Dependencies", "- pnpmを上げた"), "Added、Changed"],
    ["種類の順が逆", changelog("## [Unreleased]", "### Fixed", "- 直した", "### Added", "- 足した"), "の順に1回ずつ"],
    ["同じ種類が2回", changelog("## [Unreleased]", "### Added", "- 一", "### Added", "- 二"), "の順に1回ずつ"],
    ["種類の見出しの外の項目", changelog("## [Unreleased]", "- 足した"), "種類の見出しの下に書きます"],
    ["2行にまたがる項目", changelog("## [Unreleased]", "### Added", "- 足した", "  続き"), "1行の項目だけ"],
    ["日本語ではない項目", changelog("## [Unreleased]", "### Added", "- Add a history view"), "日本語で書きます"],
    ["空の項目", changelog("## [Unreleased]", "### Added", "- "), "空の項目"],
    ["項目の無い種類", changelog("## [Unreleased]", "### Added"), "「### Added」に項目がありません"]
  ])("CHANGELOGに問題がある場合(%s)は、問題として返す", (_name, text, problem) => {
    expect(parseChangelog(text).problems.join("\n")).toContain(problem)
  })
})

describe("前のプレリリースからの変更", () => {
  it("前のUnreleasedに無かった項目だけを、種類ごとに残す", () => {
    const previous = [{ type: "Added", entries: ["履歴のビュー"] }] as const

    const current = [
      { type: "Added", entries: ["履歴のビュー", "設定のボタン"] },
      { type: "Fixed", entries: ["読み込めない時の表示"] }
    ] as const

    expect(newChanges(current, previous)).toStrictEqual([
      { type: "Added", entries: ["設定のボタン"] },
      { type: "Fixed", entries: ["読み込めない時の表示"] }
    ])
  })

  it("前と同じなら、何も残さない", () => {
    const groups = [{ type: "Added", entries: ["履歴のビュー"] }] as const
    expect(newChanges(groups, groups)).toStrictEqual([])
  })
})

describe("項目の末尾のリンク", () => {
  const pull = "[#12](https://github.com/kkun84/reviewdesk/pull/12)"
  const commit = "[9512cb7](https://github.com/kkun84/reviewdesk/commit/9512cb7)"

  it.each([
    ["プルリクエスト", `機能(${pull})`],
    ["コミット", `機能(${commit})`],
    ["2つのリンク", `機能(${commit}、${pull})`]
  ])("%sへのリンクで終わる項目は、挙げない", (_name, entry) => {
    expect(unlinkedEntries([{ type: "Added", entries: [entry] }])).toStrictEqual([])
  })

  it.each([
    ["リンクが無い", "機能"],
    ["仮の印", "機能(#next)"],
    ["番号の無いリンク", "機能([#次](https://github.com/kkun84/reviewdesk/pull/次))"],
    ["途中にだけある", `機能(${pull})を足す`],
    ["他のページ", "機能([文書](https://example.com/pull/12))"]
  ])("%s項目は、挙げる", (_name, entry) => {
    expect(unlinkedEntries([{ type: "Added", entries: [entry] }])).toStrictEqual([entry])
  })
})

describe("リリースノート", () => {
  it("種類を日本語の見出しにして並べる", () => {
    expect(
      formatNotes([
        { type: "Added", entries: ["設定のボタン"] },
        { type: "Fixed", entries: ["読み込めない時の表示", "古い指摘の色"] }
      ])
    ).toBe("## 変更点\n\n### 追加\n\n- 設定のボタン\n\n### 修正\n\n- 読み込めない時の表示\n- 古い指摘の色\n")
  })

  it("変更が無い時は、無いことを書く", () => {
    expect(formatNotes([])).toContain("CHANGELOG.mdに載る変更はありません")
  })
})

describe("このリポジトリのCHANGELOG.md", () => {
  it("Keep a Changelogの形で書いてある", () => {
    expect(parseChangelog(readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8")).problems).toStrictEqual([])
  })
})
