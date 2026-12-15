import { describe, expect, it } from "@effect/vitest"
import { Cause, Effect, Exit, Option } from "effect"
import { renderSarif } from "../core/review-run.ts"
import { sampleRun } from "../layers/test/runs.ts"
import { TestFiles, testLayer } from "../layers/test/index.ts"
import { checkRun, deleteRun, listRuns } from "./history.ts"
import { FileAccessFailed, NotARun } from "./errors.ts"

const failureOf = <A, E>(exit: Exit.Exit<A, E>): E | undefined =>
  Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined

const RUN = ".review-history/2026-12-10_09-00-00_0001.swarm-review.sarif"

const files = {
  [RUN]: renderSarif(sampleRun),
  ".review-history/2026-12-11_09-00-00_0002.swarm-review.sarif.tmp": "{",
  ".review-history/2026-12-09_09-00-00_0003.swarm-review.sarif": "{",
  ".review-history/2026-12-08_09-00-00_0004.swarm-review.sarif": "unreadable",
  ".review-history/2026-12-07_09-00-00_0005.swarm-review.sarif": JSON.stringify({ runs: [{}] }),
  ".review-history/2026-12-06_09-00-00_0006.swarm-review.sarif/x.swarm-review.sarif": renderSarif(sampleRun),
  ".review-history/2026-12-05_09-00-00_0007.sarif": renderSarif(sampleRun),
  ".review-history/stray.txt": "not a run",
  "other/2026-12-01_00-00-00_0009.swarm-review.sarif": renderSarif(sampleRun),
  "secret.txt": "outside"
}

describe("listRuns", () => {
  it.effect("履歴フォルダの直下の.swarm-review.sarifを新しい順に読み、読めない実行も挙げる", () =>
    Effect.gen(function* () {
      const runs = yield* listRuns()
      expect(runs.map((run) => [run.id, run.status])).toStrictEqual([
        ["2026-12-10_09-00-00_0001", "complete"],
        ["2026-12-09_09-00-00_0003", "invalid"],
        ["2026-12-08_09-00-00_0004", "invalid"],
        ["2026-12-07_09-00-00_0005", "invalid"]
      ])
      expect(runs[0]).toMatchObject({ file: RUN, run: { kind: "paths" } })
      expect(runs[2]).toMatchObject({ reason: "test" })
      expect(runs[3]).toMatchObject({ reason: "runs[0].tool: オブジェクトではありません" })
    }).pipe(Effect.provide(testLayer({ files, failingPaths: [".review-history/2026-12-08_09-00-00_0004.swarm-review.sarif"] })))
  )

  it.effect("履歴フォルダの並びによらず、新しい順に並べる", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => run.id)).toStrictEqual([
        "2026-12-11_09-00-00_0004",
        "2026-12-10_09-00-00_0003",
        "2026-12-09_09-00-00_0002",
        "2026-12-08_09-00-00_0001"
      ])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            ".review-history/2026-12-10_09-00-00_0003.swarm-review.sarif": "{}",
            ".review-history/2026-12-08_09-00-00_0001.swarm-review.sarif": "{}",
            ".review-history/2026-12-11_09-00-00_0004.swarm-review.sarif": "{}",
            ".review-history/2026-12-09_09-00-00_0002.swarm-review.sarif": "{}"
          }
        })
      )
    )
  )

  it.effect("読めた実行は結果ファイルの開始時刻で並べ、読めない実行は名前の時刻で並べ、時刻の無い名前は最後に置く", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => run.id)).toStrictEqual([
        "2026-12-11_17-14-00_0002",
        "renamed",
        "2026-12-11_17-12-00_0001",
        "old-b",
        "old-a"
      ])
    }).pipe(
      Effect.provide(
        testLayer({
          files: {
            ".review-history/old-a.swarm-review.sarif": "{}",
            ".review-history/old-b.swarm-review.sarif": "{}",
            ".review-history/2026-12-11_17-12-00_0001.swarm-review.sarif": "{}",
            ".review-history/renamed.swarm-review.sarif": renderSarif(sampleRun),
            ".review-history/2026-12-11_17-14-00_0002.swarm-review.sarif": "{}"
          }
        })
      )
    )
  )

  it.effect("設定の履歴フォルダを読む", () =>
    Effect.gen(function* () {
      expect((yield* listRuns()).map((run) => [run.file, run.status])).toStrictEqual([
        ["other/2026-12-01_00-00-00_0009.swarm-review.sarif", "complete"]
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
  it.effect("結果のファイルをごみ箱に移す", () =>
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
        ".review-history/2026-12-05_09-00-00_0007.sarif",
        "other/2026-12-01_00-00-00_0009.swarm-review.sarif"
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
    ".review-history/2026-12-05_09-00-00_0007.sarif",
    ".review-history/../other/2026-12-01_00-00-00_0009.swarm-review.sarif",
    "other/2026-12-01_00-00-00_0009.swarm-review.sarif",
    ".review-history/2026-12-11_09-00-00_0002.swarm-review.sarif.tmp",
    ".review-history/.swarm-review.sarif",
    ".review-history/2026-12-06_09-00-00_0006.swarm-review.sarif/x.swarm-review.sarif"
  ])("履歴フォルダの直下の結果でないもの(%s)は通さない", (file) =>
    Effect.gen(function* () {
      expect(failureOf(yield* Effect.exit(checkRun(file)))).toStrictEqual(new NotARun({ file }))
    }).pipe(Effect.provide(testLayer({ files })))
  )
})
