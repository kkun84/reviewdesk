import { describe, expect, it } from "@effect/vitest"
import { Cause, Effect, Exit, Option } from "effect"
import { renderSarif } from "../core/review-run.ts"
import { sampleRun } from "../layers/test/runs.ts"
import { TestFiles, testLayer } from "../layers/test/index.ts"
import { checkRun, deleteRun, historyUpdate, listRuns, type FolderHistory, type RunEntry } from "./history.ts"
import { FileAccessFailed, NotARun } from "./errors.ts"

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined

const RUN = ".review-history/20261210-090000-0001.reviewdesk.sarif"

const files = {
  [RUN]: renderSarif(sampleRun),
  ".review-history/20261211-090000-0002.reviewdesk.sarif.tmp": "{",
  ".review-history/20261209-090000-0003.reviewdesk.sarif": "{",
  ".review-history/20261208-090000-0004.reviewdesk.sarif": "unreadable",
  ".review-history/20261207-090000-0005.reviewdesk.sarif": JSON.stringify({
    version: "2.1.0",
    properties: { reviewRun: { formatVersion: 2 } },
    runs: [{}]
  }),
  ".review-history/20261206-090000-0006.reviewdesk.sarif/x.reviewdesk.sarif": renderSarif(sampleRun),
  ".review-history/20261205-090000-0007.sarif": renderSarif(sampleRun),
  ".review-history/stray.txt": "not a run",
  "other/20261201-000000-0009.reviewdesk.sarif": renderSarif(sampleRun),
  "secret.txt": "outside"
}

describe("listRuns", () => {
  it.effect("履歴フォルダの直下の.reviewdesk.sarifを新しい順に読み、読めない実行も挙げる", () =>
    Effect.gen(function* () {
      const runs = yield* listRuns()
      expect(runs.map((run) => [run.id, run.status])).toStrictEqual([
        ["20261210-090000-0001", "complete"],
        ["20261209-090000-0003", "invalid"],
        ["20261208-090000-0004", "invalid"],
        ["20261207-090000-0005", "invalid"]
      ])
      expect(runs[0]).toMatchObject({ file: RUN, run: { kind: "paths" } })
      expect(runs[2]).toMatchObject({ reason: "test" })
      expect(runs[3]).toMatchObject({ reason: "runs[0].tool: オブジェクトではありません" })
    }).pipe(Effect.provide(testLayer({ files, failingPaths: [".review-history/20261208-090000-0004.reviewdesk.sarif"] })))
  )

  it.effect("履歴フォルダの並びによらず、新しい順に並べる", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => run.id)).toStrictEqual([
        "20261211-090000-0004",
        "20261210-090000-0003",
        "20261209-090000-0002",
        "20261208-090000-0001"
      ])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            ".review-history/20261210-090000-0003.reviewdesk.sarif": "{}",
            ".review-history/20261208-090000-0001.reviewdesk.sarif": "{}",
            ".review-history/20261211-090000-0004.reviewdesk.sarif": "{}",
            ".review-history/20261209-090000-0002.reviewdesk.sarif": "{}"
          }
        })
      )
    )
  )

  it.effect("読めた実行は結果ファイルの開始時刻で並べ、読めない実行は名前の時刻で並べ、時刻の無い名前は最後に置く", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => run.id)).toStrictEqual([
        "20261211-171400-0002",
        "renamed",
        "20261211-171200-0001",
        "old-b",
        "old-a"
      ])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            ".review-history/old-a.reviewdesk.sarif": "{}",
            ".review-history/old-b.reviewdesk.sarif": "{}",
            ".review-history/20261211-171200-0001.reviewdesk.sarif": "{}",
            ".review-history/renamed.reviewdesk.sarif": renderSarif(sampleRun),
            ".review-history/20261211-171400-0002.reviewdesk.sarif": "{}"
          }
        })
      )
    )
  )

  it.effect("設定の履歴フォルダを読む", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => [run.file, run.status])).toStrictEqual([
        ["other/20261201-000000-0009.reviewdesk.sarif", "complete"]
      ])
    }).pipe(Effect.provide(testLayer({ files, settings: { historyFolder: "other" } })))
  )

  it.effect("履歴フォルダが無ければ空", () =>
    Effect.gen(function* () {
      expect(yield* listRuns()).toStrictEqual([])
    }).pipe(Effect.provide(testLayer({ files, settings: { historyFolder: "none" } })))
  )
})

describe("deleteRun", () => {
  it.effect("結果ファイルをごみ箱に移す", () =>
    Effect.gen(function* () {
      yield* deleteRun(RUN, { trash: true })
      const state = yield* (yield* TestFiles).state
      expect(state.files.has(RUN)).toBe(false)
      expect(state.files.size).toBe(Object.keys(files).length - 1)
      expect(state.trashed).toStrictEqual([RUN])
    }).pipe(Effect.provide(testLayer({ files })))
  )

  it.effect("ごみ箱を使えなければ失敗し、完全に削除する指定なら消す", () =>
    Effect.gen(function* () {
      expect(failureOf(yield* Effect.exit(deleteRun(RUN, { trash: true })))).toBeInstanceOf(FileAccessFailed)
      yield* deleteRun(RUN, { trash: false })
      const state = yield* (yield* TestFiles).state
      expect(state.files.has(RUN)).toBe(false)
      expect(state.trashed).toStrictEqual([])
    }).pipe(Effect.provide(testLayer({ files, trashUnavailable: true })))
  )

  it.effect("履歴フォルダの直下の結果でなければ、何も消さない", () =>
    Effect.gen(function* () {
      for (const file of [
        "",
        "src",
        ".review-history",
        ".review-history/stray.txt",
        ".review-history/20261205-090000-0007.sarif",
        "other/20261201-000000-0009.reviewdesk.sarif"
      ]) {
        expect(failureOf(yield* Effect.exit(deleteRun(file, { trash: false })))).toBeInstanceOf(NotARun)
      }

      expect((yield* (yield* TestFiles).read).size).toBe(Object.keys(files).length)
    }).pipe(Effect.provide(testLayer({ files })))
  )
})

describe("checkRun", () => {
  it.effect("履歴フォルダの直下の結果を通す", () =>
    Effect.gen(function* () {
      expect(yield* checkRun(RUN)).toBe(RUN)
    }).pipe(Effect.provide(testLayer({ files })))
  )

  it.effect.each([
    "",
    "src",
    "secret.txt",
    ".review-history",
    ".review-history/stray.txt",
    ".review-history/20261205-090000-0007.sarif",
    ".review-history/../other/20261201-000000-0009.reviewdesk.sarif",
    "other/20261201-000000-0009.reviewdesk.sarif",
    ".review-history/20261211-090000-0002.reviewdesk.sarif.tmp",
    ".review-history/.reviewdesk.sarif",
    ".review-history/20261206-090000-0006.reviewdesk.sarif/x.reviewdesk.sarif"
  ])("履歴フォルダの直下の結果でないもの(%s)は通さない", (file) =>
    Effect.gen(function* () {
      expect(failureOf(yield* Effect.exit(checkRun(file)))).toStrictEqual(new NotARun({ file }))
    }).pipe(Effect.provide(testLayer({ files })))
  )
})

const complete = (id: string, run = sampleRun): RunEntry => ({ status: "complete", id, file: `h/${id}`, run })
const invalid = (id: string, reason: string): RunEntry => ({ status: "invalid", id, file: `h/${id}`, reason })

describe("historyUpdate", () => {
  const app = { key: "file:///app", name: "app" }
  const lib = { key: "file:///lib", name: "lib" }

  const shown: ReadonlyArray<FolderHistory> = [
    { folder: app, runs: [complete("2"), invalid("1", "壊れている")] },
    { folder: lib, runs: [complete("2")] }
  ]

  it("読み直しても中身が同じなら、変わった実行は無い", () => {
    const reloaded = [
      { folder: { ...app }, runs: [complete("2", structuredClone(sampleRun)), invalid("1", "壊れている")] },
      { folder: { ...lib }, runs: [complete("2", structuredClone(sampleRun))] }
    ]

    expect(historyUpdate(shown, reloaded)).toStrictEqual({ kind: "runs", runs: [] })
  })

  it("中身が変わった実行だけを、フォルダと一緒に挙げる", () => {
    const replied = complete("2", { ...sampleRun, successful: !sampleRun.successful })
    const repaired = complete("1")

    const latest = [
      { folder: app, runs: [complete("2"), repaired] },
      { folder: lib, runs: [replied] }
    ]

    expect(historyUpdate(shown, latest)).toStrictEqual({
      kind: "runs",
      runs: [
        { folder: app.key, entry: repaired },
        { folder: lib.key, entry: replied }
      ]
    })
  })

  it("読めない実行は、理由が変わった時に挙げる", () => {
    const entry = invalid("1", "読み込めない")
    const latest = [{ folder: app, runs: [complete("2"), entry] }, ...shown.slice(1)]

    expect(historyUpdate(shown, latest)).toStrictEqual({ kind: "runs", runs: [{ folder: app.key, entry }] })
  })

  it("読めていた実行が読めなくなった時に挙げる", () => {
    const entry = invalid("2", "壊れている")
    const latest = [...shown.slice(0, 1), { folder: lib, runs: [entry] }]

    expect(historyUpdate(shown, latest)).toStrictEqual({ kind: "runs", runs: [{ folder: lib.key, entry }] })
  })

  it.each<readonly [string, ReadonlyArray<FolderHistory>]>([
    ["実行が増えた", [{ folder: app, runs: [complete("3"), complete("2"), invalid("1", "壊れている")] }, ...shown.slice(1)]],
    ["実行が消えた", [{ folder: app, runs: [complete("2")] }, ...shown.slice(1)]],
    ["実行の並びが変わった", [{ folder: app, runs: [invalid("1", "壊れている"), complete("2")] }, ...shown.slice(1)]],
    [
      "実行が別のフォルダに移った",
      [
        { folder: app, runs: [complete("2")] },
        { folder: lib, runs: [invalid("1", "壊れている"), complete("2")] }
      ]
    ],
    ["フォルダが減った", shown.slice(0, 1)],
    [
      "フォルダの名前が変わった",
      [{ folder: { ...app, name: "renamed" }, runs: [complete("2"), invalid("1", "壊れている")] }, ...shown.slice(1)]
    ]
  ])("%s時は、一覧が変わったとみなす", (_, latest) => {
    expect(historyUpdate(shown, latest)).toStrictEqual({ kind: "list" })
  })

  it("実行の無いフォルダを開いた時は、一覧が変わったとみなす", () => {
    expect(historyUpdate([], [{ folder: app, runs: [] }])).toStrictEqual({ kind: "list" })
  })
})
