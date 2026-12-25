import { assert, describe, expect, it } from "vitest"
import { checkedRun, contentsOf, findingGuid, sampleRun, toRun, withContents } from "../layers/test/runs.ts"
import { resultId, type ReviewedDocument } from "./review-run.ts"
import { fileDescription, filesWithFindings, numberFindings, originOf, placeFindings, ruleLabelOf, subjectLabel } from "./run-view.ts"

const finding = (file: number, startLine: number) => ({
  criterion: 0,
  file,
  level: "warning" as const,
  message: "m",
  startLine,
  lines: 0,
  startColumn: undefined,
  width: undefined
})

describe("filesWithFindings", () => {
  it("指摘のあるファイルだけを、レビューした文書と指摘とともに挙げる", () => {
    const current = { path: "src/app/main.c", contents: contentsOf("src/app/main.c") }

    expect(filesWithFindings(sampleRun)).toStrictEqual([{ document: { kind: "single", current }, findings: sampleRun.findings }])
  })

  it("差分では、指摘を変更したファイルごとにまとめ、変更前と変更後の文書を添える", () => {
    const run = toRun({
      kind: "diff",
      successful: true,
      criteria: ["naming"],
      files: ["a.c", "b.c", "c.c"],
      statuses: ["modified", "added", "deleted"],
      findings: [finding(0, 1), finding(1, 2), finding(2, 3)]
    })

    expect(filesWithFindings(run).map(({ document, findings }) => [document, findings.map((item) => item.region.startLine)])).toStrictEqual(
      [
        [
          {
            kind: "compared",
            status: "modified",
            before: { path: "a.c", contents: contentsOf("before/a.c") },
            current: { path: "a.c", contents: contentsOf("after/a.c") }
          },
          [1, 3]
        ],
        [{ kind: "compared", status: "added", before: null, current: { path: "b.c", contents: contentsOf("after/b.c") } }, [2]]
      ]
    )
  })

  it("指摘の順によらず、変更したファイルをパスの順に挙げ、変更の一覧に無いファイルをその後に続ける", () => {
    const run = toRun({
      kind: "diff",
      successful: true,
      criteria: ["naming"],
      files: ["a.c", "b.c", "c.c"],
      statuses: ["unchanged", "modified", "added"],
      findings: [finding(0, 4), finding(2, 1), finding(1, 2)]
    })

    expect(filesWithFindings(run).map(({ document }) => [document.kind, document.current.path])).toStrictEqual([
      ["compared", "b.c"],
      ["compared", "c.c"],
      ["single", "a.c"]
    ])
  })

  it("差分で、同じ変更前のファイルを持つ2つの変更に指摘があれば、変更後のファイルごとに分ける", () => {
    const run = toRun({
      kind: "diff",
      successful: true,
      criteria: ["naming"],
      files: ["a.c"],
      statuses: ["modified"],
      findings: [finding(0, 1)]
    })

    assert(run.kind === "diff")
    const [original] = run.findings
    assert(original !== undefined)

    const copy = {
      kind: "compared",
      status: "copied",
      before: { path: "a.c", contents: contentsOf("before/a.c") },
      current: { path: "b.c", contents: "x\n" }
    } as const

    const shared = checkedRun({
      ...run,
      findings: [{ ...original, guid: findingGuid(1), document: copy }, original],
      diff: { ...run.diff, changes: [...run.diff.changes, { status: "copied", before: "a.c", after: "b.c" }] }
    })

    expect(
      filesWithFindings(shared).map(({ document, findings }) => [document.current.path, findings.map(({ guid }) => guid)])
    ).toStrictEqual([
      ["a.c", [findingGuid(0)]],
      ["b.c", [findingGuid(1)]]
    ])
  })
})

const before = { path: "old/a.c", contents: "" }

const current = { path: "a.c", contents: "" }

const RENAMED: ReviewedDocument = { kind: "compared", status: "renamed", before, current }

describe("originOf", () => {
  it("名前を変えたか写したファイルにだけ、元のパスを返す", () => {
    expect([
      originOf(RENAMED),
      originOf({ kind: "compared", status: "copied", before, current }),
      originOf({ kind: "compared", status: "modified", before: current, current }),
      originOf({ kind: "compared", status: "added", before: null, current }),
      originOf({ kind: "single", current })
    ]).toStrictEqual(["old/a.c", "old/a.c", undefined, undefined, undefined])
  })
})

describe("fileDescription", () => {
  it("指摘の数を書き、名前を変えたファイルには元のパスを添える", () => {
    expect([
      fileDescription({ document: { kind: "single", current }, findings: sampleRun.findings }),
      fileDescription({ document: RENAMED, findings: [...sampleRun.findings, ...sampleRun.findings] })
    ]).toStrictEqual(["1", "2 · ← old/a.c"])
  })
})

describe("subjectLabel", () => {
  it("パスのレビューでは対象のパスを並べる", () => {
    expect(subjectLabel(toRun({ kind: "paths", successful: true, criteria: ["naming"], files: ["README.md"], findings: [] }))).toBe(
      "README.md, src"
    )
  })

  it("ルートのパスは.と書く", () => {
    assert(sampleRun.kind === "paths")

    expect(subjectLabel({ ...sampleRun, targets: [{ path: "", directory: true }] })).toBe(".")
  })

  it("差分のレビューでは変更前と変更後を矢印でつなぐ", () => {
    const raw = { kind: "diff" as const, successful: true, criteria: ["naming"], files: ["a.c"], findings: [] }

    expect([subjectLabel(toRun(raw)), subjectLabel(toRun({ ...raw, afterRevision: true }))]).toStrictEqual([
      "v1.0 → 作業ツリー",
      "v1.0 → main"
    ])
  })
})

describe("ruleLabelOf", () => {
  it("観点の短い説明を使い、短い説明の無い観点と知らない観点はidのまま書く", () => {
    const run = toRun({ kind: "paths", successful: true, withCriteria: false, criteria: ["naming", "perf"], files: ["a.c"], findings: [] })

    expect([ruleLabelOf(run, "naming"), ruleLabelOf(run, "perf"), ruleLabelOf(run, "unknown")]).toStrictEqual([
      "観点 naming",
      "perf",
      "unknown"
    ])
  })
})

describe("placeFindings", () => {
  it("指摘の範囲を0始まりの行と文字に直し、終わりの列が無ければ行末までにする", () => {
    const short = withContents(sampleRun, () => "int a;\r\n  tmp2 = 1;\n")
    assert(short.kind === "paths")
    const [first] = short.findings
    assert(first !== undefined)

    const run = checkedRun({
      ...short,
      findings: [
        { ...first, region: { startLine: 2, startColumn: 3, endColumn: 7 } },
        { ...first, guid: findingGuid(1), region: { startLine: 2 } }
      ]
    })

    const placed = placeFindings(run, first.document)

    expect(placed.map(({ rule, range }) => ({ rule, range }))).toStrictEqual([
      { rule: "観点 naming", range: { startLine: 1, startCharacter: 2, endLine: 1, endCharacter: 6 } },
      { rule: "観点 naming", range: { startLine: 1, startCharacter: 0, endLine: 1, endCharacter: 11 } }
    ])
  })

  it("他のファイルの指摘は含めない", () => {
    expect(placeFindings(sampleRun, { kind: "single", current: { path: "src/app/clean.c", contents: "" } })).toStrictEqual([])
  })
})

describe("numberFindings", () => {
  it("範囲の始まりの行、文字の順に並べ、同じ位置から始まる指摘は元の順のまま、何件中の何件目かを付ける", () => {
    const [reviewed] = filesWithFindings(sampleRun)
    assert(reviewed !== undefined)
    const [sample] = placeFindings(sampleRun, reviewed.document)
    assert(sample !== undefined)

    const placedAt = (startLine: number, startCharacter: number, endLine: number) => ({
      ...sample,
      range: { startLine, startCharacter, endLine, endCharacter: 9 }
    })

    const wide = placedAt(0, 0, 90)
    const earlier = placedAt(8, 2, 8)
    const later = placedAt(8, 4, 9)
    const sameStart = placedAt(8, 4, 8)

    expect(numberFindings([later, sameStart, wide, earlier])).toStrictEqual([
      { placed: wide, number: 1, total: 4 },
      { placed: earlier, number: 2, total: 4 },
      { placed: later, number: 3, total: 4 },
      { placed: sameStart, number: 4, total: 4 }
    ])
  })
})

describe("resultId", () => {
  it.each([
    [".review-history/20261211-171300-0001.reviewdesk.sarif", "20261211-171300-0001"],
    ["pr-42.reviewdesk.sarif", "pr-42"],
    [".review-history/20261211-171300-0001.reviewdesk.json", "20261211-171300-0001"],
    ["other/tool.sarif", "tool.sarif"],
    ["other/tool.json", "tool.json"],
    [".review-history/.reviewdesk.sarif", ".reviewdesk.sarif"],
    [".review-history/.reviewdesk.json", ".reviewdesk.json"]
  ])("%sから実行の識別子%sを取り出す", (path, expected) => {
    expect(resultId(path)).toBe(expected)
  })
})
