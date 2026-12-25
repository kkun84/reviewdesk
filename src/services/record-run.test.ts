import { assert, describe, expect, it } from "@effect/vitest"
import { Cause, Effect, Exit, Option } from "effect"
import { TestClock } from "effect/testing"
import type { JsonValue } from "fast-check"
import { parseSarif } from "../core/parse-run.ts"
import { beforeOf, type ReviewRun } from "../core/review-run.ts"
import { parentsOf, TestFiles, testLayer, type TestOptions } from "../layers/test/index.ts"
import { FileAccessFailed, InvalidFindings, InvalidTarget } from "./errors.ts"
import { saveRun, validateRun, type SaveOptions, type ValidateOptions } from "./record-run.ts"

const NOW = Date.parse("2026-12-11T08:20:00.000Z")
const START_TIME = "2026-12-11T08:13:00.000Z"
const FINDINGS = "/tmp/findings.json"
const PATCH = "/tmp/diff.patch"
const CHANGES = "/tmp/changes.json"

const PATHS: SaveOptions["subject"] = { kind: "paths", targets: ["src"] }
const DIFF: SaveOptions["subject"] = { kind: "diff", diffFile: PATCH, changesFile: CHANGES, extracted: {} }

const input = (files: ReadonlyArray<string> = [FINDINGS], unfinishedCriteria: ReadonlyArray<string> = []): SaveOptions["findings"] => ({
  files,
  unfinishedCriteria
})

const options = (overrides: Partial<SaveOptions> = {}): SaveOptions => ({
  subject: PATHS,
  findings: input(),
  historyFolder: ".review-history",
  tool: { name: "reviewdesk", version: "0.1.0" },
  ...overrides
})

type Fields = Readonly<Record<string, JsonValue>>

const findingsFile = (findings: ReadonlyArray<Fields>, criterion?: string): string =>
  JSON.stringify({ ...(criterion === undefined ? {} : { criterion: { file: criterion } }), findings })

const at = (file: string, startLine: number, fields: Fields = {}) => ({ file, startLine, message: "m", ...fields })

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined

const saved = (overrides: Partial<SaveOptions>, test: TestOptions) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(NOW)
    const store = yield* TestFiles
    const before = yield* store.state
    const result = yield* saveRun(options(overrides))
    const after = yield* store.state
    const contents = after.files.get(result.resultFile)
    assert(contents !== undefined)
    expect(after).toStrictEqual({
      ...before,
      files: new Map([...before.files, [result.resultFile, contents]]),
      directories: new Set([...before.directories, ...parentsOf(result.resultFile)])
    })
    const text = new TextDecoder().decode(contents)
    const parsed = parseSarif(text)
    assert(parsed.ok)

    return { result, run: parsed.run, text }
  }).pipe(Effect.provide(testLayer(test)))

const contentsIn = (run: ReviewRun) => run.findings.map(({ document }) => [beforeOf(document)?.contents, document.current.contents])

const withoutWrites = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.gen(function* () {
    const store = yield* TestFiles
    const before = yield* store.state
    const result = yield* effect
    expect(yield* store.state).toStrictEqual(before)

    return result
  })

const refused = (overrides: Partial<SaveOptions>, test: TestOptions) =>
  Effect.gen(function* () {
    yield* TestClock.setTime(NOW)

    return failureOf(yield* withoutWrites(Effect.exit(saveRun(options(overrides)))))
  }).pipe(Effect.provide(testLayer(test)))

const validated = (request: ValidateOptions, test: TestOptions) =>
  withoutWrites(Effect.exit(validateRun(request))).pipe(
    Effect.map((exit) => (Exit.isSuccess(exit) ? exit.value : failureOf(exit))),
    Effect.provide(testLayer(test))
  )

const SOURCES = { "src/a.c": "int a;\nint b;\n", "src/clean.c": "int ok;\n" }

describe("saveRunの観点", () => {
  it.effect("観点なしの指摘を、観点を持たない結果として保存する", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, [FINDINGS]: findingsFile([at("src/a.c", 2, { level: "error" })]) }
      const { result, run } = yield* saved({ startTime: START_TIME }, { files })

      expect(result).toMatchObject({ successful: true, findings: 1 })
      expect(run).toMatchObject({
        kind: "paths",
        startTime: START_TIME,
        endTime: "2026-12-11T08:20:00.000Z",
        rules: [],
        targets: [{ path: "src", directory: true }],
        files: ["src/a.c", "src/clean.c"],
        findings: [
          {
            level: "error",
            message: "m",
            document: { kind: "single", current: { path: "src/a.c", contents: "int a;\nint b;\n" } },
            region: { startLine: 2 }
          }
        ]
      })
      expect([run.criteria, run.findings[0]?.ruleId]).toStrictEqual([undefined, undefined])
    })
  )

  it.effect("ワークスペースの内外にある観点ファイルをまとめ、終えていない観点があれば未完了の結果にする", () =>
    Effect.gen(function* () {
      const files = {
        ...SOURCES,
        ".agents/skills/security/SKILL.md": "セキュリティを見る\n",
        "/home/example/rules/naming.md": "# 命名\n",
        "docs/perf.txt": "速度を見る\n",
        "/tmp/1.json": findingsFile([at("src/a.c", 1)], "/home/example/rules/naming.md"),
        "/tmp/2.json": findingsFile([at("src/a.c", 2)], "/workspace/.agents/skills/security/SKILL.md")
      }

      const { result, run } = yield* saved({ findings: input(["/tmp/1.json", "/tmp/2.json"], ["docs/perf.txt"]) }, { files })

      expect(result).toMatchObject({ successful: false, findings: 2 })
      expect(run.rules.map((rule) => [rule.id, rule.shortDescription])).toStrictEqual([
        ["/home/example/rules/naming.md", "命名"],
        [".agents/skills/security/SKILL.md", "security"],
        ["docs/perf.txt", "perf"]
      ])
      expect(run.criteria).toMatchObject({
        documents: [{ body: "# 命名\n" }, { body: "セキュリティを見る\n" }, { body: "速度を見る\n" }],
        unfinished: ["docs/perf.txt"]
      })
      expect(run.findings.map((finding) => finding.ruleId)).toStrictEqual([
        "/home/example/rules/naming.md",
        ".agents/skills/security/SKILL.md"
      ])
    })
  )

  it.effect("指摘ファイルが無くても、終えていない観点だけの結果を保存する", () =>
    Effect.gen(function* () {
      const { result, run } = yield* saved({ findings: input([], ["a.md"]) }, { files: { ...SOURCES, "a.md": "# a\n" } })

      expect(result).toMatchObject({ successful: false, findings: 0 })
      expect(run.criteria?.unfinished).toStrictEqual(["a.md"])
    })
  )
})

const targetsOf = (run: ReviewRun) => (run.kind === "paths" ? [run.targets, run.files] : [])

describe("saveRunの対象", () => {
  it.effect("対象をまとめて並べ、履歴フォルダとバージョン管理のフォルダを除いてレビューしたファイルに挙げる", () =>
    Effect.gen(function* () {
      const files = {
        ...SOURCES,
        "README.md": "r",
        ".git/config": "x",
        ".svn/entries": "x",
        ".hg/hgrc": "x",
        ".review-history/old.txt": "x",
        "node_modules/a/index.js": "x",
        [FINDINGS]: findingsFile([])
      }

      const mixed = yield* saved({ subject: { kind: "paths", targets: ["src/a.c", "./src/", "README.md", "src"] } }, { files })
      const whole = yield* saved({ subject: { kind: "paths", targets: ["src", "."] } }, { files, others: ["src/link"] })

      expect(targetsOf(mixed.run)).toStrictEqual([
        [
          { path: "README.md", directory: false },
          { path: "src", directory: true }
        ],
        ["README.md", "src/a.c", "src/clean.c"]
      ])
      expect(targetsOf(whole.run)).toStrictEqual([[{ path: "", directory: true }], ["README.md", "src/a.c", "src/clean.c"]])

      const same = yield* saved({ subject: { kind: "paths", targets: ["README.md", "src"] } }, { files })
      const sameWhole = yield* saved({ subject: { kind: "paths", targets: ["."] } }, { files, others: ["src/link"] })
      expect([mixed.text, whole.text]).toStrictEqual([same.text, sameWhole.text])
    })
  )

  it.effect("ワークスペースの外の対象と、見つからない対象を拒む", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, [FINDINGS]: findingsFile([]) }
      const targets = (...paths: ReadonlyArray<string>) => refused({ subject: { kind: "paths", targets: paths } }, { files })

      expect(yield* targets("src", "../x", "/abs")).toStrictEqual(
        new InvalidTarget({ detail: "ワークスペース内の相対パスで指定してください: ../x, /abs" })
      )
      expect(yield* targets("src", "none", "src/none.c")).toStrictEqual(new InvalidTarget({ detail: "見つかりません: none, src/none.c" }))
    })
  )
})

describe("saveRunの履歴フォルダと時刻", () => {
  const files = { ...SOURCES, [FINDINGS]: findingsFile([]) }

  it.effect("結果ファイルの名前を開始時刻から決め、同じ名前があれば作り直す", () =>
    Effect.gen(function* () {
      const taken = "logs/reviews/20261211-171300-0001.reviewdesk.sarif"

      const { result } = yield* saved({ historyFolder: "./logs/reviews/", startTime: START_TIME }, { files: { ...files, [taken]: "x" } })

      expect(result.resultFile).toMatch(/^logs\/reviews\/20261211-171300-[0-9a-f]{4}\.reviewdesk\.sarif$/u)
      expect(result.resultFile).not.toBe(taken)
    })
  )

  it.effect("空いている名前が見つからなければ、保存をあきらめる", () =>
    Effect.gen(function* () {
      const taken = ".review-history/20261211-172000-0102.reviewdesk.sarif"
      const exit = yield* TestClock.setTime(NOW).pipe(Effect.andThen(Effect.exit(saveRun(options()))))

      expect(failureOf(exit)).toMatchObject({ path: ".review-history", detail: "新しい実行IDを決められませんでした" })
      expect((yield* (yield* TestFiles).read).get(taken)).toStrictEqual(new TextEncoder().encode("x"))
    }).pipe(
      Effect.provide(testLayer({ files: { ...files, ".review-history/20261211-172000-0102.reviewdesk.sarif": "x" }, entropy: [1, 2] }))
    )
  )

  it.effect.each([
    [{ historyFolder: "../logs" }, "--historyにはワークスペース内のフォルダを相対パスで指定してください(../logs)"],
    [{ historyFolder: "." }, "--historyにはワークスペース内のフォルダを相対パスで指定してください(.)"],
    [{ startTime: "2026-12-11" }, "--start-timeがUTCの日時(2026-12-13T07:35:03.000Zの形)ではありません(2026-12-11)"],
    [{ startTime: "2026-12-11T08:20:00.001Z" }, "--start-timeが現在時刻より後です(2026-12-11T08:20:00.001Z)"]
  ] as const)("%jを拒む", ([overrides, detail]) =>
    Effect.gen(function* () {
      expect(yield* refused(overrides, { files })).toStrictEqual(new InvalidTarget({ detail }))
    })
  )
})

const invalid = (...errors: ReadonlyArray<string>) => new InvalidFindings({ errors })

describe("saveRunの指摘ファイルの誤り", () => {
  it.effect("読めない指摘ファイルの誤りを全部挙げる", () =>
    Effect.gen(function* () {
      const files = {
        ...SOURCES,
        "/tmp/broken.json": findingsFile([at("src/a.c", 0), { file: "src/a.c", startLine: 1 }]),
        "/tmp/binary.json": new Uint8Array([0]),
        "/tmp/sjis.json": new Uint8Array([0x83, 0x65]),
        "/tmp/folder.json/x": "x"
      }

      const names = ["broken", "none", "binary", "sjis", "folder"].map((name) => `/tmp/${name}.json`)

      const failure = yield* refused({ findings: input(names) }, { files })

      expect(failure).toStrictEqual(
        invalid(
          "/tmp/broken.json: findings[0].startLine: 1以上の整数ではありません",
          "/tmp/broken.json: findings[1].message: 文字列ではありません",
          "/tmp/none.json: 指摘ファイルがありません",
          "/tmp/binary.json: 指摘ファイルがバイナリです",
          "/tmp/sjis.json: UTF-8として読めないバイト列があります",
          "/tmp/folder.json: 指摘ファイルを読み込めません(not found)"
        )
      )
    })
  )

  it.effect("無い観点ファイルを全部挙げる", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, [FINDINGS]: findingsFile([], "rules/none.md") }

      expect(yield* refused({ findings: input([FINDINGS], ["other.md"]) }, { files })).toStrictEqual(
        invalid("rules/none.md: 観点ファイルがありません", "other.md: 観点ファイルがありません")
      )
    })
  )

  it.effect("スナップショットを取れないファイルへの指摘を、指摘の場所とともに挙げる", () =>
    Effect.gen(function* () {
      const files = {
        ...SOURCES,
        "src/logo.png": new Uint8Array([1, 0]),
        "src/sjis.c": new Uint8Array([0x83, 0x65]),
        [FINDINGS]: findingsFile(["src/none.c", "src/logo.png", "src/sjis.c", "src", "src/none.c"].map((file) => at(file, 1)))
      }

      expect(yield* refused({}, { files })).toStrictEqual(
        invalid(
          `${FINDINGS}: findings[3]: ワークスペースのsrcをファイルとして読み込めません(src): not found`,
          `${FINDINGS}: findings[1]: ワークスペースのsrc/logo.pngはバイナリなので、スナップショットを取れません`,
          `${FINDINGS}: findings[0]: ワークスペースのsrc/none.cがありません(src/none.c)`,
          `${FINDINGS}: findings[4]: ワークスペースのsrc/none.cがありません(src/none.c)`,
          `${FINDINGS}: findings[2]: ワークスペースのsrc/sjis.cにUTF-8として読めないバイト列があります`
        )
      )
    })
  )

  it.effect("ファイルの範囲の外への指摘を拒む", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, [FINDINGS]: findingsFile([at("src/a.c", 1), at("src/a.c", 9)]) }

      expect(yield* refused({}, { files })).toStrictEqual(
        invalid(
          `${FINDINGS}: findings[1]: src/a.cに指摘の位置(9行目)がありません。行と列は、ファイルの行数と各行の長さの範囲内に収めてください`
        )
      )
    })
  )
})

const TWO_FOLDERS = JSON.stringify({
  before: { folder: "v1", label: "変更前" },
  after: { folder: "v2", label: "変更後" },
  changes: [
    { status: "modified", before: "main.c", after: "main.c" },
    { status: "added", after: "new.c" }
  ]
})

const DIFF_FILES = {
  "v1/main.c": "int n;\nend\n",
  "v2/main.c": "int count;\nend\n",
  "v2/new.c": "x\n",
  [PATCH]: "--- main.c\n+++ main.c\n@@ -1,2 +1,2 @@\n-int n;\n+int count;\n end\n--- /dev/null\n+++ new.c\n@@ -0,0 +1 @@\n+x\n",
  [CHANGES]: TWO_FOLDERS
}

const REVISION_FILES = {
  "main.c": "int count;\n",
  [PATCH]: "--- main.c\n+++ main.c\n@@ -1 +1 @@\n-int n;\n+int count;\n",
  [CHANGES]: JSON.stringify({
    before: { repositoryUri: "https://example.com/app.git", revisionId: "a1" },
    after: { folder: "." },
    changes: [{ status: "modified", before: "main.c", after: "main.c" }]
  }),
  [FINDINGS]: findingsFile([at("main.c", 1)])
}

describe("saveRunとワークスペースの外を指すリンク", () => {
  it.effect("中を指すリンクの対象は、先がフォルダなら中のファイルを挙げ、外を指すリンクの対象は拒む", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, "in/b.c": "x", "out/c.c": "x", [FINDINGS]: findingsFile([]) }
      const others = ["in", "link.c", "out"]
      const { run } = yield* saved({ subject: { kind: "paths", targets: ["in", "link.c"] } }, { files, others })
      const rejected = yield* refused({ subject: { kind: "paths", targets: ["out"] } }, { files, others, linksToOutside: ["out"] })

      expect(targetsOf(run)).toStrictEqual([
        [
          { path: "in", directory: true },
          { path: "link.c", directory: false }
        ],
        ["in/b.c", "link.c"]
      ])
      expect(rejected).toMatchObject({ path: "out", detail: "outside the workspace" })
    })
  )

  it.effect("一覧する権限の無いフォルダを指すリンクの対象は、ファイルとして保存せずに拒む", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, "in/b.c": "x", [FINDINGS]: findingsFile([]) }
      const rejected = yield* refused({ subject: { kind: "paths", targets: ["in"] } }, { files, others: ["in"], unlistablePaths: ["in"] })

      expect(rejected).toStrictEqual(new FileAccessFailed({ path: "in", detail: "permission denied" }))
    })
  )

  it.effect("ワークスペースの外を指すリンクを通るファイルへの指摘を、指摘の誤りとして挙げる", () =>
    Effect.gen(function* () {
      const files = { ...SOURCES, "link/b.c": "x\n", [FINDINGS]: findingsFile([at("src/a.c", 1), at("link/b.c", 1)]) }

      expect(yield* refused({}, { files, linksToOutside: ["link"] })).toStrictEqual(
        invalid(`${FINDINGS}: findings[1]: ワークスペースのlink/b.cをファイルとして読み込めません(link/b.c): outside the workspace`)
      )
    })
  )

  it.effect("ワークスペースの外を指すリンクのフォルダは、リビジョンから取り出した側では読み、フォルダの状態では拒む", () =>
    Effect.gen(function* () {
      const files = {
        "link/main.c": "int n;\n",
        ...REVISION_FILES
      }

      const { run } = yield* saved({ subject: { ...DIFF, extracted: { before: "link" } } }, { files, linksToOutside: ["link"] })

      const rejected = yield* refused({ subject: DIFF }, { files: { ...DIFF_FILES, [FINDINGS]: findingsFile([]) }, linksToOutside: ["v2"] })

      expect(contentsIn(run)).toStrictEqual([["int n;\n", "int count;\n"]])
      expect(rejected).toMatchObject({ path: "v2/main.c", detail: "outside the workspace" })
    })
  )
})

describe("saveRunの差分", () => {
  it.effect("ワークスペース内の2つのフォルダを比べ、指摘のある変更の両側の中身を入れる", () =>
    Effect.gen(function* () {
      const files = { ...DIFF_FILES, [FINDINGS]: findingsFile([at("main.c", 1)]) }
      const { run } = yield* saved({ subject: DIFF }, { files })
      assert(run.kind === "diff")

      expect(run.diff).toMatchObject({ before: { folder: "v1", label: "変更前" }, after: { folder: "v2", label: "変更後" } })
      expect(run.diff.changes).toHaveLength(2)
      expect(run.findings.map(({ document }) => document)).toStrictEqual([
        {
          kind: "compared",
          status: "modified",
          before: { path: "main.c", contents: "int n;\nend\n" },
          current: { path: "main.c", contents: "int count;\nend\n" }
        }
      ])
    })
  )

  it.effect("リビジョンの側は、取り出したフォルダから読む", () =>
    Effect.gen(function* () {
      const files = {
        "/tmp/base/main.c": "int n;\n",
        ...REVISION_FILES
      }

      const { run } = yield* saved({ subject: { ...DIFF, extracted: { before: "/tmp/base" } } }, { files })
      const missing = yield* refused({ subject: DIFF }, { files })

      expect(contentsIn(run)).toStrictEqual([["int n;\n", "int count;\n"]])
      expect(missing).toStrictEqual(
        invalid("--before-dir: beforeにリビジョンを指定した時は、そのリビジョンを取り出したフォルダを指定してください")
      )
    })
  )

  it.effect("変更された行の外への指摘を拒む", () =>
    Effect.gen(function* () {
      const files = { ...DIFF_FILES, [FINDINGS]: findingsFile([at("main.c", 2)]) }

      expect(yield* refused({ subject: DIFF }, { files })).toStrictEqual(
        invalid(`${FINDINGS}: findings[0]: main.cの2行目は変更された行ではありません。main.cで変更された行は1行目です`)
      )
    })
  )

  it.effect("読めない差分と変更の一覧の誤りを、指摘ファイルの誤りと一緒に挙げる", () =>
    Effect.gen(function* () {
      const files = { [CHANGES]: "{}", [PATCH]: "@@ -1 +1 @@\n-a\n+b\n", [FINDINGS]: "[]" }
      const broken = yield* refused({ subject: DIFF }, { files })
      const absent = yield* refused({ subject: DIFF }, { files: { [FINDINGS]: findingsFile([]) } })

      expect(broken).toStrictEqual(
        invalid(
          `${CHANGES}: before: オブジェクトではありません`,
          `${PATCH}: 1行目: ハンクの前に、---と+++の行がありません`,
          `${FINDINGS}: オブジェクトではありません`
        )
      )
      expect(absent).toStrictEqual(invalid(`${CHANGES}: 変更の一覧がありません`, `${PATCH}: 差分がありません`))
    })
  )

  it.effect("差分のファイルが変更の一覧に無いか、一覧のファイルが状態のフォルダに無ければ挙げる", () =>
    Effect.gen(function* () {
      const files = {
        "v2/main.c": "int count;\nend\n",
        [CHANGES]: TWO_FOLDERS,
        [PATCH]: "--- v1/main.c\n+++ v2/main.c\n@@ -1 +1 @@\n-int n;\n+int count;\n",
        [FINDINGS]: findingsFile([])
      }

      expect(yield* refused({ subject: DIFF }, { files })).toStrictEqual(
        invalid(
          `${PATCH}: 変更後のv2/main.cが、${CHANGES}の変更の一覧にありません。差分のパスは、変更後の状態のフォルダからの相対パスにしてください`,
          `${CHANGES}: changes[0].before: 変更前の状態にありません(main.c)`,
          `${CHANGES}: changes[1].after: 変更後の状態にありません(new.c)`
        )
      )
    })
  )
})

const STALE_ADVICE =
  "差分を作った後にファイルが変わったなら、差分を作り直し、指摘の行を確かめ直してください。作り直しても違うファイルには、指摘を付けられません"

describe("差分を作った後に書き換わったファイル", () => {
  const files = { ...DIFF_FILES, [FINDINGS]: findingsFile([at("main.c", 1)]) }

  it.effect("変更後のファイルの行がずれていれば、指摘を違う行に付けて保存せずに拒む", () =>
    Effect.gen(function* () {
      const edited = { ...files, "v2/main.c": "// 追加\nint count;\nend\n" }
      const failure = invalid(`${PATCH}: main.cの1行目が、変更後の状態のファイル(v2/main.c)と違います。${STALE_ADVICE}`)

      expect(yield* refused({ subject: DIFF }, { files: edited })).toStrictEqual(failure)
      expect(yield* validated({ subject: DIFF, findings: input() }, { files: edited })).toStrictEqual(failure)
    })
  )

  it.effect("指摘の行が無くなっていても、差分と違うことを理由に挙げる", () =>
    Effect.gen(function* () {
      expect(yield* refused({ subject: DIFF }, { files: { ...files, "v2/main.c": "" } })).toStrictEqual(
        invalid(`${PATCH}: main.cの1行目が、変更後の状態のファイル(v2/main.c)と違います。${STALE_ADVICE}`)
      )
    })
  )

  it.effect("変更前のファイルか、指摘の無いファイルが書き換わっていても、指摘の位置は変わらないので保存する", () =>
    Effect.gen(function* () {
      const { run } = yield* saved({ subject: DIFF }, { files: { ...files, "v1/main.c": "int m;\n", "v2/new.c": "y\nx\n" } })

      expect(run.findings).toHaveLength(1)
    })
  )
})

describe("validateRun", () => {
  it.effect("対象だけ、指摘ファイルだけ、両方のどれでも検証でき、何も書かない", () =>
    Effect.gen(function* () {
      const files = { ...DIFF_FILES, [FINDINGS]: findingsFile([at("main.c", 1)]) }

      expect(yield* validated({ subject: DIFF }, { files })).toStrictEqual({ findings: 0 })
      expect(yield* validated({ findings: input() }, { files })).toStrictEqual({ findings: 1 })
      expect(yield* validated({ subject: DIFF, findings: input() }, { files })).toStrictEqual({ findings: 1 })
    })
  )

  it.effect("対象だけの誤りと、対象を渡した時だけ分かる指摘の誤りを見つける", () =>
    Effect.gen(function* () {
      const files = { ...DIFF_FILES, [CHANGES]: "{}", [FINDINGS]: findingsFile([at("main.c", 9)]) }
      const subject: SaveOptions["subject"] = { kind: "paths", targets: ["v2"] }

      expect(yield* validated({ subject: DIFF }, { files })).toStrictEqual(invalid(`${CHANGES}: before: オブジェクトではありません`))
      expect(yield* validated({ findings: input() }, { files })).toStrictEqual({ findings: 1 })
      expect(yield* validated({ subject, findings: input() }, { files })).toStrictEqual(
        invalid(`${FINDINGS}: findings[0]: ワークスペースのmain.cがありません(main.c)`)
      )
    })
  )
})
