import { describe, expect, it } from "@effect/vitest"
import { Cause, Effect, Exit, Option } from "effect"
import { renderSarif } from "../core/review-run.ts"
import { sampleRun } from "../layers/test/runs.ts"
import { TestFiles, testLayer } from "../layers/test/index.ts"
import { checkRun, deleteRun, listRunFiles, readRunFile } from "./history.ts"
import type { FileStore, Settings } from "./ports.ts"
import { runStore } from "./run-store.ts"
import { FileAccessFailed, NotARun } from "./errors.ts"

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined

const RUN = ".review-history/20261210-090000-0001.reviewdesk.sarif"

const JSON_RUN = ".review-history/20261210-090000-0001.reviewdesk.json"

const files = {
  [RUN]: renderSarif(sampleRun),
  ".review-history/20261211-090000-0002.reviewdesk.sarif.tmp": "{",
  ".review-history/20261209-090000-0003.reviewdesk.sarif": "{",
  ".review-history/20261208-090000-0004.reviewdesk.sarif": "unreadable",
  ".review-history/20261207-090000-0005.reviewdesk.sarif": JSON.stringify({
    version: "2.1.0",
    properties: { reviewRun: { formatVersion: 3 } },
    runs: [{}]
  }),
  ".review-history/20261206-090000-0006.reviewdesk.sarif/x.reviewdesk.sarif": renderSarif(sampleRun),
  ".review-history/20261205-090000-0007.sarif": renderSarif(sampleRun),
  ".review-history/20261204-090000-0008.json": renderSarif(sampleRun),
  ".review-history/stray.txt": "not a run",
  "other/20261201-000000-0009.reviewdesk.sarif": renderSarif(sampleRun),
  "secret.txt": "outside"
}

const loadedRuns = Effect.gen(function* () {
  const workspace = yield* Effect.context<FileStore | Settings>()

  const store = runStore({
    stamp: () => Effect.succeed(null),
    read: (source) => Effect.provideContext(readRunFile(source), workspace)
  })

  const list = listRunFiles().pipe(
    Effect.map((found) => found.map((file) => ({ file, source: file }))),
    Effect.provideContext(workspace)
  )

  yield* store.refresh([{ folder: { key: "", name: "" }, list }], () => false)

  return store.history().flatMap(({ runs }) => runs)
})

describe("履歴の一覧", () => {
  it.effect("履歴フォルダの直下の.reviewdesk.sarifを新しい順に読み、読めない実行も挙げる", () =>
    Effect.gen(function* () {
      const runs = yield* loadedRuns
      expect(runs.map((run) => [run.id, run.status])).toStrictEqual([
        ["20261210-090000-0001", "complete"],
        ["20261209-090000-0003", "invalid"],
        ["20261208-090000-0004", "invalid"],
        ["20261207-090000-0005", "invalid"]
      ])
      expect(runs[0]).toMatchObject({ file: RUN, run: { kind: "paths" } })
      expect(runs[2]).toMatchObject({ reason: "test" })
      expect(runs[3]).toMatchObject({ reason: "runs[0].tool: この項目がありません(オブジェクトが要ります)" })
    }).pipe(Effect.provide(testLayer({ files, failingPaths: [".review-history/20261208-090000-0004.reviewdesk.sarif"] })))
  )

  it.effect("履歴フォルダの並びによらず、新しい順に並べる", () =>
    Effect.gen(function* () {
      expect((yield* loadedRuns).map((run) => run.id)).toStrictEqual([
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
      expect((yield* loadedRuns).map((run) => run.id)).toStrictEqual([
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
      expect((yield* loadedRuns).map((run) => [run.file, run.status])).toStrictEqual([
        ["other/20261201-000000-0009.reviewdesk.sarif", "complete"]
      ])
    }).pipe(Effect.provide(testLayer({ files, settings: { historyFolder: "other" } })))
  )

  it.effect("履歴フォルダが無ければ空", () =>
    Effect.gen(function* () {
      expect(yield* loadedRuns).toStrictEqual([])
    }).pipe(Effect.provide(testLayer({ files, settings: { historyFolder: "none" } })))
  )
})

describe("履歴の一覧の.reviewdesk.json", () => {
  it.effect("履歴フォルダの直下の.reviewdesk.jsonも.reviewdesk.sarifと一緒に並べ、名前だけが同じ2つも両方挙げる", () =>
    Effect.gen(function* () {
      expect((yield* loadedRuns).map((run) => [run.id, run.file, run.status])).toStrictEqual([
        ["20261210-090000-0001", JSON_RUN, "complete"],
        ["20261209-090000-0002", ".review-history/20261209-090000-0002.reviewdesk.sarif", "invalid"],
        ["20261209-090000-0002", ".review-history/20261209-090000-0002.reviewdesk.json", "invalid"]
      ])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            [JSON_RUN]: renderSarif(sampleRun),
            ".review-history/20261209-090000-0002.reviewdesk.json": "{",
            ".review-history/20261209-090000-0002.reviewdesk.sarif": "{"
          }
        })
      )
    )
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

  it.effect(".reviewdesk.jsonの結果ファイルだけをごみ箱に移し、名前だけが同じ.reviewdesk.sarifは残す", () =>
    Effect.gen(function* () {
      yield* deleteRun(JSON_RUN, { trash: true })
      const state = yield* (yield* TestFiles).state
      expect([...state.files.keys()]).toStrictEqual([RUN])
      expect(state.trashed).toStrictEqual([JSON_RUN])
    }).pipe(Effect.provide(testLayer({ files: { [RUN]: renderSarif(sampleRun), [JSON_RUN]: renderSarif(sampleRun) } })))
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
        ".review-history/20261204-090000-0008.json",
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
    ".review-history/.reviewdesk.json",
    ".review-history/20261204-090000-0008.json",
    ".review-history/20261206-090000-0006.reviewdesk.sarif/x.reviewdesk.sarif"
  ])("履歴フォルダの直下の結果でないもの(%s)は通さない", (file) =>
    Effect.gen(function* () {
      expect(failureOf(yield* Effect.exit(checkRun(file)))).toStrictEqual(new NotARun({ file }))
    }).pipe(Effect.provide(testLayer({ files })))
  )
})
