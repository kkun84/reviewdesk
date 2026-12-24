import { Result } from "effect"
import type { JsonValue } from "fast-check"
import { assert, describe, expect, it } from "vitest"
import { combineFindings, outsideChangedLines, outsideSnapshot, parseFindingsFile, type FindingDraft } from "./findings.ts"
import type { ReviewKind } from "./review-run.ts"

const SOURCE = "part.json"

const parseText = (text: string, kind: ReviewKind = "paths") => parseFindingsFile(text, SOURCE, kind)

const FINDING = { file: "src/a.c", startLine: 1, message: "m" }

type Fields = Readonly<Record<string, JsonValue>>

const written = (findings: ReadonlyArray<JsonValue>, criterion?: Fields): string => JSON.stringify({ criterion, findings })

const errorsOf = (text: string): ReadonlyArray<string> => Result.getOrThrow(Result.flip(parseText(text)))

const draftOf = (finding: Fields, kind: ReviewKind = "paths"): FindingDraft => {
  const [draft] = Result.getOrThrow(parseText(written([finding]), kind)).findings
  assert(draft !== undefined)

  return draft
}

describe("parseFindingsFile", () => {
  it("観点付きの指摘ファイルから、ファイルの場所と出どころを記録し、省略した項目に既定値を入れる", () => {
    const text = written([{ file: "src/b.c", startLine: 3, message: "m" }], { file: "review-criteria/naming.md", title: "命名" })

    expect(parseText(text)).toStrictEqual(
      Result.succeed({
        criterion: { file: "review-criteria/naming.md", title: "命名" },
        findings: [
          {
            level: "warning",
            message: "m",
            location: { side: undefined, path: "src/b.c" },
            region: { startLine: 3 },
            source: "part.json: findings[0]"
          }
        ],
        source: SOURCE
      })
    )
  })

  it("観点なしの指摘ファイルではruleIdを付けず、$schemaを許す", () => {
    const text = JSON.stringify({ $schema: "../schemas/findings.schema.json", findings: [FINDING] })
    const parsed = Result.getOrThrow(parseText(text))

    expect(Object.keys(parsed)).toStrictEqual(["findings", "source"])
    expect(parsed.findings.map((finding) => Object.keys(finding))).toStrictEqual([["level", "message", "location", "region", "source"]])
  })

  it("パスの書き方の揺れを揃え、列の付いた位置と重大度と修正案を読む", () => {
    const fix = { description: "消す", lines: [] }
    const region = { startLine: 3, startColumn: 2, endLine: 4, endColumn: 1 }

    expect(draftOf({ file: "./src\\a.c", ...region, level: "error", message: "m", fix })).toMatchObject({
      level: "error",
      location: { path: "src/a.c" },
      region,
      fix
    })
  })

  it("差分のレビューでは、指摘を変更後の状態のファイルに付ける", () => {
    expect(draftOf(FINDING, "diff").location).toStrictEqual({ side: "after", path: "src/a.c" })
  })

  it("指摘の誤りを全部集めて返す", () => {
    const findings = [
      { ...FINDING, file: "C:/outside.c" },
      { ...FINDING, file: "src/.." },
      { ...FINDING, startLine: 0 },
      { ...FINDING, message: "" },
      { ...FINDING, level: "fatal" },
      [],
      { startLine: 1, message: "m" },
      { ...FINDING, fix: { lines: ["x"] } },
      { ...FINDING, fix: { description: "d", lines: ["x\ny"] } },
      { ...FINDING, fix: { description: "d", lines: [], extra: 1 } },
      { ...FINDING, extra: 1, category: "x" }
    ]

    expect(errorsOf(written(findings))).toStrictEqual([
      "part.json: findings[0].file: ファイルを相対パスで書いてください(C:/outside.c)",
      "part.json: findings[1].file: ファイルを相対パスで書いてください(src/..)",
      "part.json: findings[2].startLine: 1以上の整数ではありません",
      "part.json: findings[3].message: 空の文字列です",
      "part.json: findings[4].level: error、warning、noteのどれでもありません",
      "part.json: findings[5]: オブジェクトではありません",
      "part.json: findings[6].file: この項目がありません(文字列が要ります)",
      "part.json: findings[7].fix.description: この項目がありません(文字列が要ります)",
      "part.json: findings[8].fix.lines[0]: 1つの要素に改行を含められません。1行を1つの要素として書いてください",
      "part.json: findings[9].fix: 知らない項目があります(extra)",
      "part.json: findings[10]: 知らない項目があります(extra、category)"
    ])
  })

  it("最上位の誤りを拒む", () => {
    expect(errorsOf("{")).toStrictEqual([expect.stringMatching(/^part\.json: JSONとして読めません/u)])
    expect(errorsOf("[]")).toStrictEqual(["part.json: オブジェクトではありません"])
    expect(errorsOf("{}")).toStrictEqual(["part.json: findings: この項目がありません(配列が要ります)"])
    expect(errorsOf(JSON.stringify({ findings: [], extra: 1 }))).toStrictEqual(["part.json: 知らない項目があります(extra)"])
  })
})

describe("parseFindingsFileの観点", () => {
  it.each([
    ["ワークスペースからの相対パス", "./.claude\\skills/sec/SKILL.md", ".claude/skills/sec/SKILL.md"],
    ["ドライブから始まる絶対パス", "C:\\work\\app2\\naming.md", "C:/work/app2/naming.md"],
    ["共有フォルダの絶対パス", "\\\\server\\share\\rules\\naming.md", "//server/share/rules/naming.md"],
    ["ルートから始まる絶対パス", "/home/example/rules/naming.md", "/home/example/rules/naming.md"],
    ["//から始まる2区間の絶対パス", "//tmp/naming.md", "//tmp/naming.md"]
  ])("%sを読む", (_label, file, expected) => {
    expect(Result.getOrThrow(parseText(written([], { file }))).criterion).toStrictEqual({ file: expected })
  })

  it("1024文字の題を読む", () => {
    const criterion = { file: "a.md", title: "あ".repeat(1024) }

    expect(Result.getOrThrow(parseText(written([], criterion))).criterion).toStrictEqual(criterion)
  })

  it.each([
    [
      { file: "../rules/naming.md" },
      "criterion.file: 観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください(../rules/naming.md)"
    ],
    [
      { file: "/rules/../naming.md" },
      "criterion.file: 観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください(/rules/../naming.md)"
    ],
    [{ title: "命名" }, "criterion.file: この項目がありません(文字列が要ります)"],
    [{ file: "a.md", title: "" }, "criterion.title: 空の文字列です"],
    [{ file: "a.md", title: "あ".repeat(1025) }, "criterion.title: 1024文字を超えています"],
    [{ file: "a.md", label: "x" }, "criterion: 知らない項目があります(label)"]
  ])("観点%jの誤りを返す", (criterion, error) => {
    expect(errorsOf(written([], criterion))).toStrictEqual([`part.json: ${error}`])
  })
})

const UNRULED = { findings: [], source: "free.json" }
const NAMING = { criterion: { file: "a.md", title: "命名" }, findings: [], source: "naming.json" }

describe("combineFindings", () => {
  it("観点のある指摘ファイルと未完了の観点を渡した順に並べ、指摘に観点を付ける", () => {
    const finding = draftOf(FINDING)

    expect(combineFindings([{ ...NAMING, findings: [finding] }], ["./b.md"])).toStrictEqual(
      Result.succeed({
        kind: "ruled",
        criteria: [
          { file: "a.md", title: "命名", completed: true },
          { file: "b.md", completed: false }
        ],
        findings: [{ ...finding, ruleId: "a.md" }]
      })
    )
  })

  it("観点なしの指摘ファイルは1つだけを受け付ける", () => {
    expect(combineFindings([UNRULED], [])).toStrictEqual(Result.succeed({ kind: "unruled", findings: [] }))
    expect(combineFindings([UNRULED, UNRULED], [])).toStrictEqual(
      Result.fail(["--findings: 観点を使わないレビューでは、指摘ファイルを1つにまとめてください"])
    )
  })

  it("観点の有る無しの混在、観点の重複、読めない観点のパスを拒む", () => {
    expect(combineFindings([NAMING, UNRULED, NAMING], ["a.md", "../bad.md"])).toStrictEqual(
      Result.fail([
        "free.json: 観点のあるレビューでは、全ての指摘ファイルにcriterionを書いてください",
        "--unfinished-criterion: 観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください(../bad.md)",
        "naming.json: criterion.file: 観点ファイルが重複しています(a.md)",
        "--unfinished-criterion: 観点ファイルが重複しています(a.md)"
      ])
    )
    expect(combineFindings([NAMING, UNRULED], [])).toStrictEqual(
      Result.fail(["free.json: 観点のあるレビューでは、全ての指摘ファイルにcriterionを書いてください"])
    )
  })
})

const outside = (region: Fields): ReadonlyArray<string> => outsideSnapshot(draftOf({ file: "a.c", message: "m", ...region }), "a\nb\n")

describe("outsideSnapshotとoutsideChangedLines", () => {
  it("スナップショットの中の位置は通す", () => {
    expect([outside({ startLine: 2 }), outside({ startLine: 1, startColumn: 1, endColumn: 2 })]).toStrictEqual([[], []])
  })

  it.each([
    [{ startLine: 4 }, "4"],
    [{ startLine: 1, startColumn: 3 }, "1"],
    [{ startLine: 2, endLine: 4_294_967_297 }, "2〜4294967297"]
  ])("スナップショットの外を指す%jは拒む", (region, lines) => {
    expect(outside(region)).toStrictEqual([
      `part.json: findings[0]: a.cに指摘の位置(${lines}行目)がありません。行と列は、ファイルの行数と各行の長さの範囲内に収めてください`
    ])
  })

  it("変更された行の外を指す指摘は、外の行を範囲で挙げる", () => {
    const changed = new Map([["a.c", [3, 4, 5]]])

    const outsideOf = (region: Fields) => outsideChangedLines(changed, draftOf({ file: "a.c", message: "m", ...region }, "diff"))

    expect([outsideOf({ startLine: 3, endLine: 5 }), outsideOf({ startLine: 4, endLine: 6, endColumn: 1 })]).toStrictEqual([[], []])
    expect(outsideOf({ startLine: 1, endLine: 7 })).toStrictEqual([
      "part.json: findings[0]: a.cの1〜2、6〜7行目は変更された行ではありません。a.cで変更された行は3〜5行目です"
    ])
    expect(outsideChangedLines(new Map(), draftOf(FINDING, "diff"))).toStrictEqual([
      "part.json: findings[0]: src/a.cには変更された行がありません。差分のレビューでは、指摘を変更された行に付けます"
    ])
  })
})
