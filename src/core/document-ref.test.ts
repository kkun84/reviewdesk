import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { rawRun, sampleRun, toRun, type RawStatus } from "../layers/test/runs.ts"
import {
  artifactLocation,
  criterionLocation,
  documentAuthority,
  documentEntries,
  documentPath,
  documentRef,
  documentText,
  pairLocations,
  resolveLocation,
  workspacePathOf,
  type DocumentRef,
  type FileLocation
} from "./document-ref.ts"
import type { DiffPair, ReviewRun } from "./review-run.ts"

const SOURCE = "file:///work/日本語/.review-history/a b.reviewdesk.sarif"

const authority = documentAuthority(SOURCE)

const diffRun = (statuses: ReadonlyArray<RawStatus>, folder = ""): ReviewRun =>
  toRun({
    kind: "diff",
    successful: true,
    criteria: ["naming.md", "security/input.md"],
    files: statuses.map((_, at) => `src/f${at}.c`),
    statuses,
    folder,
    findings: []
  })

const criteriaRun = (criteria: ReadonlyArray<string>): ReviewRun =>
  toRun({ kind: "paths", successful: true, criteria, files: ["src/a.c"], findings: [] })

const firstPair = (run: ReviewRun): DiffPair => {
  const pair = run.kind === "diff" ? run.diff.pairs[0] : undefined

  if (pair === undefined) throw new Error("変更前と変更後の組が無い")

  return pair
}

const crossedRun = (pair: DiffPair): ReviewRun => {
  const run = diffRun(["modified"])
  const artifacts = run.artifacts.map((artifact, index) => ({ ...artifact, path: `${index}.c` }))

  return run.kind === "diff" ? { ...run, artifacts, diff: { ...run.diff, pairs: [pair] } } : run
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
      ...run.artifacts.flatMap((_, index) => artifactLocation(run, index) ?? []),
      ...(run.kind === "diff" ? run.diff.pairs : []).flatMap((pair) => Object.values<FileLocation>({ ...pairLocations(run, pair) })),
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
    const pair = firstPair(run)

    expect(artifactLocation(sampleRun, 0)).toStrictEqual({ segment: "files", path: "src/app/main.c" })
    expect(artifactLocation(sampleRun, 99)).toBeUndefined()
    expect(pairLocations(run, pair)).toStrictEqual({
      before: { segment: "before", path: "old/src/f0.c" },
      after: { segment: "after", path: "src/f0.c" }
    })
    expect(resolveLocation(run, { segment: "before", path: "old/src/f0.c" })).toBe(pair.before)
    expect(resolveLocation(run, { segment: "after", path: "src/f0.c" })).toBe(pair.after)
  })

  it("足したファイルの変更前は、空の文書にする", () => {
    const run = diffRun(["added"])
    const { before } = pairLocations(run, firstPair(run))

    expect(before).toStrictEqual({ segment: "before", path: "src/f0.c" })
    expect(resolveLocation(run, before)).toBeNull()
    expect(documentText(run, before)).toBe("")
  })

  it.each<DiffPair>([
    { status: "modified", before: 1, after: 1 },
    { status: "modified", before: 0, after: 0 }
  ])("変更前か変更後が反対の側のファイルを指す結果ファイルでは、空の文書に見せない", (pair) => {
    const run = crossedRun(pair)
    const { before, after } = pairLocations(run, pair)

    expect([before, after].map((location) => documentText(run, location))).not.toContain("")
  })

  it.each<FileLocation>([
    { segment: "before", path: "other.c" },
    { segment: "files", path: "src/f0.c" },
    { segment: "files", path: "naming.md" },
    { segment: "criteria", path: "src/f0.c" },
    { segment: "criteria", path: "naming.js" }
  ])("レビューに無い$segmentの$pathには、中身が無い", (location) => {
    const run = diffRun(["added"])

    expect(resolveLocation(run, location)).toBeUndefined()
    expect(documentText(run, location)).toBeUndefined()
  })

  it("同じパスのスナップショットが2つあれば、先のものを開く", () => {
    const run: ReviewRun = {
      ...sampleRun,
      artifacts: [
        { side: undefined, path: "a.c", contents: "先" },
        { side: undefined, path: "a.c", contents: "後" }
      ]
    }

    expect(documentText(run, { segment: "files", path: "a.c" })).toBe("先")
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
    const run: ReviewRun = {
      ...sampleRun,
      artifacts: ["src/a.c", "src-old/b.c"].map((path) => ({ side: undefined, path, contents: "" }))
    }

    expect([...documentEntries(run, at({ segment: "files", path: "src" }))]).toStrictEqual([["a.c", "file"]])
    expect([...documentEntries(run, at({ segment: "files", path: "none" }))]).toStrictEqual([])
  })
})
