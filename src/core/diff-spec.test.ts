import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { parseDiffSpec, resolveDiffFolders, unlistedPaths, type DiffSpec } from "./diff-spec.ts"

const REPOSITORY = "https://github.com/example/app.git"
const BEFORE = { repositoryUri: REPOSITORY, revisionId: "a1b2c3d", branch: "main", label: "main (a1b2c3d)" }
const FOLDER = { folder: "." }

const spec = (changes: ReadonlyArray<unknown>, before: unknown = BEFORE, after: unknown = FOLDER): string =>
  JSON.stringify({ before, after, changes })

const parse = (text: string) => parseDiffSpec(text, "c.json")

const errorsOf = (text: string): ReadonlyArray<string> => Result.getOrThrow(Result.flip(parse(text)))

describe("parseDiffSpec", () => {
  it("状態と変更を読み、パスの書き方の揺れを揃える", () => {
    const changes = [
      { status: "modified", before: "src\\a.c", after: "./src/a.c" },
      { status: "renamed", before: "old.c", after: "lib/new.c" },
      { status: "added", after: "n.c" },
      { status: "deleted", before: "d.c", after: null }
    ]

    expect(parse(spec(changes, { repositoryUri: REPOSITORY, revisionId: "a1b2c3d" }, { folder: "./app//", label: "" }))).toStrictEqual(
      Result.succeed({
        before: { revision: { repositoryUri: REPOSITORY, revisionId: "a1b2c3d" } },
        after: { folder: "app" },
        changes: [
          { status: "modified", before: "src/a.c", after: "src/a.c" },
          { status: "renamed", before: "old.c", after: "lib/new.c" },
          { status: "added", before: null, after: "n.c" },
          { status: "deleted", before: "d.c", after: null }
        ]
      })
    )
  })

  it("変更前にも変更後にもワークスペース内のフォルダを指定でき、$schemaを許す", () => {
    const text = JSON.stringify({
      $schema: "../schemas/changes.schema.json",
      before: { folder: "before/src", label: "変更前" },
      after: { folder: "after/src", label: "変更後" },
      changes: []
    })

    expect(parse(text)).toStrictEqual(
      Result.succeed({ before: { folder: "before/src", label: "変更前" }, after: { folder: "after/src", label: "変更後" }, changes: [] })
    )
  })

  it("リポジトリのURIから、認証情報と手元のフォルダの場所を除いて読む", () => {
    const before = { repositoryUri: "https://user:dummy@example.com/app.git", revisionId: "1" }
    const after = { repositoryUri: "file:///home/me/app", revisionId: "2", branch: "topic", label: "topic" }

    expect(parse(spec([], before, after))).toStrictEqual(
      Result.succeed({
        before: { revision: { repositoryUri: "https://example.com/app.git", revisionId: "1" } },
        after: { label: "topic", revision: { repositoryUri: "file:///app", revisionId: "2", branch: "topic" } },
        changes: []
      })
    )
  })

  it("変更ごとの誤りを全部集めて返す", () => {
    const changes = [
      { status: "added", before: "a.c", after: "a.c" },
      { status: "deleted", after: "b.c" },
      { status: "copied", before: "c.c" },
      { status: "modified", before: "/x.c", after: "x.c" },
      { status: "moved", before: "y.c", after: "y.c" },
      { status: "deleted", before: "e.c", after: "e.c" },
      { status: "added", after: "./" },
      { status: "added", after: "ok.c", extra: true }
    ]

    expect(errorsOf(spec(changes))).toStrictEqual([
      "c.json: changes[0]: addedにはafterだけを書きます",
      "c.json: changes[1]: deletedにはbeforeだけを書きます",
      "c.json: changes[2]: copiedにはbeforeとafterの両方を書きます",
      "c.json: changes[3].before: 状態のフォルダ内のファイルを相対パスで書いてください(/x.c)",
      "c.json: changes[4].status: added、deleted、modified、renamed、copiedのどれでもありません",
      "c.json: changes[5]: deletedにはbeforeだけを書きます",
      "c.json: changes[6].after: 状態のフォルダ内のファイルを相対パスで書いてください(./)",
      "c.json: changes[7]: 知らない項目があります(extra)"
    ])
  })

  it("変更後の同じファイルを2つの変更が持てば拒み、変更前の同じファイルは許す", () => {
    const changes = [
      { status: "modified", before: "a.c", after: "a.c" },
      { status: "copied", before: "a.c", after: "b.c" },
      { status: "added", after: "a.c" },
      { status: "deleted", before: "z.c" },
      { status: "deleted", before: "y.c" }
    ]

    expect(errorsOf(spec(changes))).toStrictEqual(["c.json: changes[2].after: 変更後のファイルパスが複数の変更で重複しています(a.c)"])
    expect(errorsOf(spec([{ status: "moved" }, ...changes]))).toStrictEqual([
      "c.json: changes[0].status: added、deleted、modified、renamed、copiedのどれでもありません"
    ])
  })
})

describe("parseDiffSpecの変更前と変更後", () => {
  it.each([
    [{ repositoryUri: REPOSITORY }, FOLDER, "c.json: before.revisionId: 文字列ではありません"],
    [{ revisionId: "a1b2c3d" }, FOLDER, "c.json: before.repositoryUri: 文字列ではありません"],
    [
      { ...BEFORE, repositoryUri: "git@github.com:example/app.git" },
      FOLDER,
      "c.json: before.repositoryUri: 絶対URIではありません(git@github.com:example/app.git)"
    ],
    [{ ...BEFORE, branch: "" }, FOLDER, "c.json: before.branch: 空の文字列です"],
    [{ ...BEFORE, label: 1 }, FOLDER, "c.json: before.label: 文字列ではありません"],
    [BEFORE, { label: "作業ツリー" }, "c.json: after.repositoryUri: 文字列ではありません"],
    [BEFORE, { folder: ".", label: 1 }, "c.json: after.label: 文字列ではありません"],
    ["main", FOLDER, "c.json: before: オブジェクトではありません"],
    [BEFORE, ".", "c.json: after: オブジェクトではありません"],
    [{ folder: "../before" }, FOLDER, "c.json: before.folder: ワークスペース内のフォルダを相対パスで書いてください(../before)"],
    [BEFORE, { folder: 1 }, "c.json: after.folder: 文字列ではありません"],
    [BEFORE, { folder: ".", repositoryUri: REPOSITORY }, "c.json: after: folderとリビジョンの項目は、どちらか一方だけを書きます"],
    [BEFORE, { folder: ".", revisionId: "e5f6a7b" }, "c.json: after: folderとリビジョンの項目は、どちらか一方だけを書きます"],
    [BEFORE, { folder: ".", branch: "main" }, "c.json: after: folderとリビジョンの項目は、どちらか一方だけを書きます"],
    [BEFORE, { folder: ".", extra: 1 }, "c.json: after: 知らない項目があります(extra)"],
    [{ ...BEFORE, extra: 1 }, FOLDER, "c.json: before: 知らない項目があります(extra)"]
  ])("変更前が%j、変更後が%jなら、誤りの場所を挙げて拒む", (before, after, error) => {
    expect(errorsOf(spec([], before, after))).toStrictEqual([error])
  })

  it("オブジェクトでない物、知らない項目のある物、変更の一覧が無い物を拒む", () => {
    expect([
      errorsOf("[]"),
      errorsOf(JSON.stringify({ before: BEFORE, after: FOLDER, changes: [], unknown: 1 })),
      errorsOf(JSON.stringify({ before: BEFORE, after: FOLDER }))
    ]).toStrictEqual([
      ["c.json: オブジェクトではありません"],
      ["c.json: 知らない項目があります(unknown)"],
      ["c.json: changes: 配列ではありません"]
    ])
  })
})

const REVISION_TO_FOLDER: DiffSpec = {
  before: { revision: { repositoryUri: REPOSITORY, revisionId: "1" } },
  after: { folder: "src" },
  changes: []
}

describe("resolveDiffFolders", () => {
  it("リビジョンの側には取り出したフォルダを使い、folderの側にはそのフォルダを使う", () => {
    expect(resolveDiffFolders(REVISION_TO_FOLDER, { before: "/tmp/b" })).toStrictEqual(Result.succeed({ before: "/tmp/b", after: "src" }))
  })

  it("リビジョンの側に取り出したフォルダが無いか、folderの側に指定があれば拒む", () => {
    expect(resolveDiffFolders(REVISION_TO_FOLDER, { after: "/tmp/a" })).toStrictEqual(
      Result.fail([
        "--before-dir: beforeにリビジョンを指定した時は、そのリビジョンを取り出したフォルダを指定してください",
        "--after-dir: afterにfolderを指定した時は使えません"
      ])
    )
  })
})

describe("unlistedPaths", () => {
  it("差分にあって変更の一覧に無い、変更後のファイルを挙げる", () => {
    const patched = { added: [1], lines: [] }

    const files = new Map([
      ["a.c", patched],
      ["src/a.c", patched]
    ])

    expect(unlistedPaths([{ status: "added", before: null, after: "a.c" }], files)).toStrictEqual(["src/a.c"])
  })
})
