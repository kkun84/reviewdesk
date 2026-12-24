import { Result } from "effect"
import { assert, describe, expect, it } from "vitest"
import { listedFiles, parseDiffSpec, resolveDiffFolders, type DiffSpec } from "./diff-spec.ts"
import type { PatchedFile } from "./patch.ts"
import { diffPair, type DiffChange, type DiffStatus } from "./review-run.ts"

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
    [{ repositoryUri: REPOSITORY }, FOLDER, "c.json: before.revisionId: この項目がありません(文字列が要ります)"],
    [{ revisionId: "a1b2c3d" }, FOLDER, "c.json: before.repositoryUri: この項目がありません(文字列が要ります)"],
    [
      { ...BEFORE, repositoryUri: "git@github.com:example/app.git" },
      FOLDER,
      "c.json: before.repositoryUri: 絶対URIではありません(git@github.com:example/app.git)"
    ],
    [{ ...BEFORE, branch: "" }, FOLDER, "c.json: before.branch: 空の文字列です"],
    [{ ...BEFORE, label: 1 }, FOLDER, "c.json: before.label: 文字列ではありません"],
    [BEFORE, { label: "作業ツリー" }, "c.json: after.repositoryUri: この項目がありません(文字列が要ります)"],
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
      ["c.json: changes: この項目がありません(配列が要ります)"]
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

const change = (status: DiffStatus, before: string | null, after: string | null): DiffChange => {
  const pair = diffPair(status, before, after)
  assert(pair !== undefined)

  return pair
}

const file = (before: string | null, after: string | null): PatchedFile => ({ before, after, blocks: { before: [], after: [] } })

describe("listedFiles", () => {
  it("差分に出たファイルを、変更の種類も合う変更と組にする", () => {
    const changes = [
      change("added", null, "new.c"),
      change("deleted", "gone.c", null),
      change("renamed", "old.c", "moved.c"),
      change("copied", "main.c", "copy.c"),
      change("modified", "main.c", "main.c")
    ]

    const files = changes.map(({ before, after }) => file(before, after))

    expect(listedFiles(changes, files)).toStrictEqual({
      listed: changes.map((item, at) => ({ file: files[at], change: item })),
      unlisted: []
    })
  })

  it("SVNのように両側に同じパスを書いた差分は、追加、削除、コピー、名前の変更の前後のどれとも組にするが、コピー元とは組にしない", () => {
    const added = change("added", null, "new.c")
    const deleted = change("deleted", "gone.c", null)
    const renamed = change("renamed", "old.c", "moved.c")
    const copied = change("copied", "main.c", "copy.c")
    const pairs = [added, deleted, renamed, renamed, copied] as const
    const files = ["new.c", "gone.c", "moved.c", "old.c", "copy.c", "main.c"].map((path) => file(path, path))

    expect(listedFiles([added, deleted, renamed, copied], files)).toStrictEqual({
      listed: pairs.map((item, at) => ({ file: files[at], change: item })),
      unlisted: ["main.cの変更"]
    })
  })

  it("一覧に無い変更と、種類の違う変更を、直し方が分かる形で1回ずつ挙げる", () => {
    const changes = [change("added", null, "moved.c"), change("deleted", "old.c", null), change("modified", "new.c", "new.c")]

    expect(
      listedFiles(changes, [file("old.c", "moved.c"), file(null, "new.c"), file("gone.c", null), file("a.c", "a.c"), file("a.c", "a.c")])
    ).toStrictEqual({
      listed: [],
      unlisted: ["old.cからmoved.cへの変更(renamedかcopied)", "追加したnew.c(added)", "削除したgone.c(deleted)", "a.cの変更"]
    })
  })
})
