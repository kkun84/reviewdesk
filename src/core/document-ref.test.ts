import * as fc from "fast-check"
import { assert, describe, expect, it } from "vitest"
import { checkedRun, contentsOf, findingGuid, rawRun, sampleRun, toRun, type RawStatus } from "../layers/test/runs.ts"
import {
  beforeLocation,
  criterionLocation,
  currentLocation,
  documentAuthority,
  documentEntries,
  documentPath,
  documentRef,
  documentText,
  resolveLocation,
  workspaceFileOf,
  workspacePathOf,
  type DocumentRef,
  type FileLocation
} from "./document-ref.ts"
import type { ComparedDocument, DiffChange, ReviewedDocument, ReviewRun } from "./review-run.ts"

const SOURCE = "file:///work/日本語/.review-history/a b.reviewdesk.sarif"

const authority = documentAuthority(SOURCE)

const finding = (file: number) => ({
  criterion: 0,
  file,
  level: "warning" as const,
  message: "m",
  startLine: 1,
  lines: 0,
  startColumn: undefined,
  width: undefined
})

const diffRun = (statuses: ReadonlyArray<RawStatus>, folder = ""): ReviewRun =>
  toRun({
    kind: "diff",
    successful: true,
    criteria: ["naming.md", "security/input.md"],
    files: statuses.map((_, at) => `src/f${at}.c`),
    statuses,
    folder,
    findings: statuses.map((_, at) => finding(at))
  })

const criteriaRun = (criteria: ReadonlyArray<string>): ReviewRun =>
  toRun({ kind: "paths", successful: true, criteria, files: ["src/a.c"], findings: [] })

const comparedIn = (run: ReviewRun): ComparedDocument => {
  const document = run.findings[0]?.document
  assert(document?.kind === "compared")

  return document
}

const runWith = (documents: ReadonlyArray<ReviewedDocument>, changes: ReadonlyArray<DiffChange>): ReviewRun => {
  const base = diffRun(["added"])
  assert(base.kind === "diff")
  const [first] = base.findings
  assert(first !== undefined)

  return checkedRun({
    ...base,
    findings: documents.map((document, index) => ({ ...first, guid: findingGuid(index), document })),
    diff: { ...base.diff, changes }
  })
}

const at = (location: FileLocation): DocumentRef => ({ kind: "file", source: SOURCE, ...location })

const documentsUnder = (run: ReviewRun, folder: string): ReadonlyArray<string> => {
  const ref = documentRef(authority, folder)

  return [...(ref === undefined ? [] : documentEntries(run, ref))].flatMap(([name, type]) =>
    type === "directory" ? documentsUnder(run, `${folder}${name}/`) : [`${folder}${name}`]
  )
}

const textAt = (run: ReviewRun, path: string): string | undefined => {
  const ref = documentRef(authority, path)

  return ref?.kind === "file" ? documentText(run, ref) : undefined
}

const documentPathsOf = (run: ReviewRun): ReadonlySet<string> =>
  new Set(
    [
      ...run.findings.flatMap(({ document }) => [
        currentLocation(run, document),
        ...(document.kind === "compared" ? [beforeLocation(document)] : [])
      ]),
      ...(run.criteria?.documents ?? []).map(({ ruleId }) => criterionLocation(ruleId))
    ].map((location) => documentPath(location))
  )

const ROOT: DocumentRef = { kind: "root", source: SOURCE }

describe("文書の場所と、結果ファイルのURI", () => {
  it.each(["file:///a.reviewdesk.sarif", SOURCE, "vscode-remote://ssh+host/a%20b.reviewdesk.json", "file:///a\tb"])(
    "%sを、大文字と小文字の区別が消えるauthorityに入れて、元に戻せる",
    (source) => {
      expect(documentRef(documentAuthority(source).toUpperCase().toLowerCase(), "/")).toStrictEqual({ kind: "root", source })
      expect(documentAuthority(source)).toMatch(/^[0-9a-f]+$/u)
    }
  )

  it.each<FileLocation>([
    { segment: "files", path: "src/a b.c" },
    { segment: "before", path: "日本語/a.c" },
    { segment: "after", path: "a.c" },
    { segment: "empty", path: "src/a.c" },
    { segment: "criteria", path: "security/input.md" }
  ])("$segmentの$pathを、パスにして元に戻せる", (location) => {
    expect(documentRef(authority, documentPath(location))).toStrictEqual(at(location))
  })

  it("先頭の区間だけのパスは、そのフォルダを指す", () => {
    expect(documentRef(authority, "/files")).toStrictEqual(at({ segment: "files", path: "" }))
    expect(documentRef(authority, "")).toStrictEqual(ROOT)
  })

  it.each([
    ["知らない区間", authority, "/other/a.c"],
    ["空のauthority", "", "/files/a.c"],
    ["桁の足りないauthority", "616", "/files/a.c"],
    ["16進数でないauthority", "zz", "/files/a.c"]
  ])("%sは、文書を指さない", (_, invalid, path) => {
    expect(documentRef(invalid, path)).toBeUndefined()
  })
})

describe("レビューの中の文書", () => {
  it("対象のファイルはfilesに、差分の片側はbeforeとafterに置く", () => {
    const run = diffRun(["renamed"])
    const document = comparedIn(run)
    const [sample] = sampleRun.findings
    assert(sample !== undefined)

    expect([currentLocation(sampleRun, sample.document), beforeLocation(document), currentLocation(run, document)]).toStrictEqual([
      { segment: "files", path: "src/app/main.c" },
      { segment: "before", path: "old/src/f0.c" },
      { segment: "after", path: "src/f0.c" }
    ])
    expect(resolveLocation(run, { segment: "before", path: "old/src/f0.c" })).toStrictEqual({
      kind: "before",
      contents: contentsOf("before/old/src/f0.c")
    })
    expect(resolveLocation(run, { segment: "after", path: "src/f0.c" })).toStrictEqual({ kind: "current", document })
  })

  it("足したファイルの変更前は、emptyに置いた空の文書にする", () => {
    const run = diffRun(["added"])
    const before = beforeLocation(comparedIn(run))

    expect(before).toStrictEqual({ segment: "empty", path: "src/f0.c" })
    expect(documentText(run, before)).toBe("")
  })

  it.each<FileLocation>([
    { segment: "before", path: "other.c" },
    { segment: "before", path: "src/f0.c" },
    { segment: "empty", path: "other.c" },
    { segment: "files", path: "src/f0.c" },
    { segment: "files", path: "naming.md" },
    { segment: "criteria", path: "src/f0.c" },
    { segment: "criteria", path: "naming.js" }
  ])("レビューに無い$segmentの$pathには、中身が無い", (location) => {
    const run = diffRun(["added"])

    expect(resolveLocation(run, location)).toBeUndefined()
    expect(documentText(run, location)).toBeUndefined()
  })

  it("観点は、レビューした時の観点ファイルの中身のまま開ける", () => {
    const run = diffRun(["added"])
    const location = criterionLocation("naming.md")

    expect(location).toStrictEqual({ segment: "criteria", path: "naming.md" })
    expect(documentText(run, location)).toContain("# 観点 naming")
    expect(documentText(run, criterionLocation("unknown.md"))).toBeUndefined()
  })

  it("ワークスペースの外の観点ファイルは、一覧からたどって開けるが、ワークスペースには対応するファイルが無い", () => {
    const outside = "/home/criteria/naming.md"
    const run = criteriaRun([outside])

    expect(documentsUnder(run, "/criteria/")).toStrictEqual([documentPath(criterionLocation(outside))])
    expect(textAt(run, documentPath(criterionLocation(outside)))).toContain("# 観点")
    expect(workspacePathOf(run, criterionLocation(outside))).toBeUndefined()
  })
})

describe("a.cの名前をb.cに変え、新しいa.cを足した差分", () => {
  const added: ComparedDocument = { kind: "compared", status: "added", before: null, current: { path: "a.c", contents: "int added;\n" } }

  const renamed: ComparedDocument = {
    kind: "compared",
    status: "renamed",
    before: { path: "a.c", contents: "int old;\n" },
    current: { path: "b.c", contents: "int moved;\n" }
  }

  const changes: ReadonlyArray<DiffChange> = [
    { status: "added", before: null, after: "a.c" },
    { status: "renamed", before: "a.c", after: "b.c" }
  ]

  it.each([
    ["足したファイルが先", [added, renamed]],
    ["名前を変えたファイルが先", [renamed, added]]
  ])("足したa.cの変更前は空に、b.cの変更前は元のa.cの中身になる(指摘は%s)", (_, documents) => {
    const run = runWith(documents, changes)

    expect(documentText(run, beforeLocation(added))).toBe("")
    expect(documentText(run, beforeLocation(renamed))).toBe("int old;\n")
  })

  it("一覧では、空の文書と変更前のファイルが別のフォルダに並ぶ", () => {
    const run = runWith([added, renamed], changes)

    expect(Object.fromEntries(documentEntries(run, ROOT))).toStrictEqual({
      after: "directory",
      before: "directory",
      criteria: "directory",
      empty: "directory"
    })
    expect([...documentEntries(run, at({ segment: "empty", path: "" }))]).toStrictEqual([["a.c", "file"]])
    expect([...documentEntries(run, at({ segment: "before", path: "" }))]).toStrictEqual([["a.c", "file"]])
  })

  it("足したa.cがワークスペースにあっても、変更前の側には対応するファイルが無い", () => {
    const run = runWith([added, renamed], changes)

    expect(workspacePathOf(run, currentLocation(run, added))).toBe("a.c")
    expect(workspacePathOf(run, beforeLocation(added))).toBeUndefined()
    expect(workspacePathOf(run, beforeLocation(renamed))).toBeUndefined()
  })
})

describe("ワークスペースのファイルとの対応", () => {
  it("対象のファイルは同じパスに、差分の変更後は比べたフォルダの中に、観点は観点のフォルダの中にある", () => {
    const run = diffRun(["modified"], "sub")

    expect(workspacePathOf(sampleRun, { segment: "files", path: "src/app/main.c" })).toBe("src/app/main.c")
    expect(workspacePathOf(run, { segment: "after", path: "src/f0.c" })).toBe("sub/src/f0.c")
    expect(workspacePathOf(run, criterionLocation("security/input.md"))).toBe("review-criteria/security/input.md")
  })

  it("差分の変更前と、レビューに無い観点には、対応するファイルが無い", () => {
    const run = diffRun(["modified"])

    expect(workspacePathOf(run, { segment: "before", path: "src/f0.c" })).toBeUndefined()
    expect(workspacePathOf(run, criterionLocation("unknown.md"))).toBeUndefined()
  })
})

describe("workspaceFileOf", () => {
  const revisions = toRun({ kind: "diff", successful: true, criteria: [], files: ["a.c"], afterRevision: true, findings: [] })

  it.each([
    ["パスのレビューのファイル", sampleRun, "src/a.c", "src/a.c"],
    ["比べたフォルダの中のファイル", diffRun(["modified"], "sub"), "src/a.c", "sub/src/a.c"],
    ["作業ツリーのファイル", diffRun(["modified"]), "src/a.c", "src/a.c"],
    ["リビジョンのファイル", revisions, "a.c", undefined]
  ])("%sに対応するワークスペースのパスを返す", (_, run, path, expected) => {
    expect(workspaceFileOf(run, path)).toBe(expected)
  })
})

describe("フォルダとして見た一覧", () => {
  it("ルートからたどると、スナップショット、片側の無い差分の空の文書、観点に、ちょうど1度ずつ着き、どれも開ける", () => {
    fc.assert(
      fc.property(rawRun, (raw) => {
        const run = toRun(raw)
        const documents = documentsUnder(run, "/")

        expect(documents.toSorted()).toStrictEqual([...documentPathsOf(run)].toSorted())
        expect(documents.filter((path) => textAt(run, path) === undefined)).toStrictEqual([])
      })
    )
  })

  it("名前の途中までが同じフォルダの中身を混ぜず、無いフォルダは空にする", () => {
    const run = toRun({
      kind: "paths",
      successful: true,
      criteria: [],
      files: ["src/a.c", "src-old/b.c"],
      findings: [finding(0), finding(1)]
    })

    expect([...documentEntries(run, at({ segment: "files", path: "src" }))]).toStrictEqual([["a.c", "file"]])
    expect([...documentEntries(run, at({ segment: "files", path: "none" }))]).toStrictEqual([])
  })
})
