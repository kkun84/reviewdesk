import { Result } from "effect"
import { assert, describe, expect, it } from "vitest"
import { checkedRun, findingGuid, replyFrom, sampleRun, toRun } from "../layers/test/runs.ts"
import {
  documentsOf,
  replaceReplies,
  reviewRun,
  runProblemMessage,
  type ComparedDocument,
  type DiffChange,
  type ReviewedDocument,
  type RunInput
} from "./review-run.ts"

const messagesOf = (run: RunInput) => Result.mapError(reviewRun(run), (problems) => problems.map((problem) => runProblemMessage(problem)))

const single = (path: string, contents: string): ReviewedDocument => ({ kind: "single", current: { path, contents } })

const modified = (path: string, before: string, after: string): ComparedDocument => ({
  kind: "compared",
  status: "modified",
  before: { path, contents: before },
  current: { path, contents: after }
})

const copied = (from: string, path: string, before: string): ComparedDocument => ({
  kind: "compared",
  status: "copied",
  before: { path: from, contents: before },
  current: { path, contents: "int copy;\n" }
})

const CHANGES: ReadonlyArray<DiffChange> = [
  { status: "modified", before: "a.c", after: "a.c" },
  { status: "copied", before: "a.c", after: "b.c" }
]

const diffOf = (documents: ReadonlyArray<ReviewedDocument>): RunInput => {
  const base = toRun({ kind: "diff", successful: true, criteria: [], files: ["a.c"], findings: [] })
  assert(base.kind === "diff")

  return {
    ...base,
    findings: documents.map((document, at) => ({
      guid: findingGuid(at),
      level: "note",
      message: "m",
      document,
      region: { startLine: 1 },
      replies: []
    })),
    diff: { ...base.diff, changes: CHANGES }
  }
}

const UNLISTED = Result.fail(["レビューした文書が、変更の一覧と違います"])

describe("reviewRun", () => {
  it("観点のある実行の、観点の無い指摘を拒む", () => {
    assert(sampleRun.kind === "paths")

    const run = {
      ...sampleRun,
      findings: sampleRun.findings.map(({ ruleId: _ruleId, ...finding }) => finding)
    }

    expect(messagesOf(run)).toStrictEqual(Result.fail(["観点のある実行ですが、指摘にruleIdがありません"]))
  })
})

describe("reviewRunの文書", () => {
  it("同じファイルへの指摘は、別々に作った文書でも、値が等しければ受け入れる", () => {
    const run = diffOf([modified("a.c", "int a;\n", "int b;\n"), modified("a.c", "int a;\n", "int b;\n")])

    expect(reviewRun(run)).toStrictEqual(Result.succeed(run))
  })

  it.each<readonly [string, ReviewedDocument]>([
    ["変更後の中身", modified("a.c", "int a;\n", "int c;\n")],
    ["変更前の中身", modified("a.c", "int c;\n", "int b;\n")],
    ["変更の種類", { ...modified("a.c", "int a;\n", "int b;\n"), status: "added", before: null }],
    [
      "変更の種類だけ",
      {
        kind: "compared",
        status: "renamed",
        before: { path: "a.c", contents: "int a;\n" },
        current: { path: "a.c", contents: "int b;\n" }
      }
    ],
    ["比べたかどうか", single("a.c", "int b;\n")]
  ])("同じファイルへの指摘で、%sの違う文書を拒む", (_, document) => {
    expect(messagesOf(diffOf([modified("a.c", "int a;\n", "int b;\n"), document]))).toStrictEqual(
      Result.fail(["同じファイルへの前の指摘と、レビューした文書が違います"])
    )
  })

  it.each<readonly [string, ReviewedDocument]>([
    ["変更の一覧に無いファイルを比べた文書", modified("c.c", "", "")],
    ["変更の一覧と種類の違う文書", { kind: "compared", status: "added", before: null, current: { path: "a.c", contents: "" } }],
    ["変更の一覧と変更前のパスの違う文書", copied("c.c", "b.c", "")],
    ["変更の一覧にあるファイルを1つだけで持つ文書", single("b.c", "")]
  ])("%sを拒む", (_, document) => {
    expect(messagesOf(diffOf([document]))).toStrictEqual(UNLISTED)
  })

  it("変更の一覧に無いファイルを1つだけで持つ文書を受け入れる", () => {
    const run = diffOf([single("c.c", "int c;\n")])

    expect(reviewRun(run)).toStrictEqual(Result.succeed(run))
  })

  it("変更前の同じファイルを持つ2つの文書は、変更前の中身が同じ時だけ受け入れる", () => {
    const original = modified("a.c", "int a;\n", "int b;\n")
    const same = diffOf([original, copied("a.c", "b.c", "int a;\n")])

    expect(reviewRun(same)).toStrictEqual(Result.succeed(same))
    expect(messagesOf(diffOf([original, copied("a.c", "b.c", "int c;\n")]))).toStrictEqual(
      Result.fail(["変更前の同じファイルを持つ前の指摘と、変更前の中身が違います"])
    )
  })

  it("誤りのある指摘を、何番目かで示す", () => {
    const run = diffOf([modified("a.c", "int a;\n", "int b;\n"), single("b.c", ""), copied("a.c", "b.c", "")])

    expect(reviewRun(run)).toStrictEqual(
      Result.fail([
        { kind: "UnlistedDocument", finding: 1 },
        { kind: "DifferentDocument", finding: 2 }
      ])
    )
  })
})

describe("documentsOf", () => {
  it("指摘のあるファイルの文書を、変更後のパスごとに1つずつ挙げる", () => {
    const [first, other] = [modified("a.c", "int a;\n", "int b;\n"), single("c.c", "int c;\n")]

    expect([...documentsOf(diffOf([first, other, first]))]).toStrictEqual([
      ["a.c", first],
      ["c.c", other]
    ])
  })
})

describe("replaceReplies", () => {
  it("パスのレビューでも差分のレビューでも、指摘の返信だけを、指摘の順に差し替える", () => {
    const reply = replyFrom({
      id: "6f9619ff-8b86-4d01-b42d-00c04fc964ff",
      time: "2026-12-13T01:00:00.000Z",
      author: { name: "suzuki", kind: "person" },
      action: "comment",
      text: "直した。"
    })

    const diff = checkedRun(diffOf([single("c.c", ""), single("d.c", "")]))
    const [first, second] = diff.findings
    const [only] = sampleRun.findings
    const replies = [[], [reply]]

    expect(replaceReplies(diff, (at) => replies.slice(at, at + 1).flat())).toStrictEqual({
      ...diff,
      findings: [first, { ...second, replies: [reply] }]
    })
    expect(replaceReplies(sampleRun, () => [reply])).toStrictEqual({ ...sampleRun, findings: [{ ...only, replies: [reply] }] })
  })
})
