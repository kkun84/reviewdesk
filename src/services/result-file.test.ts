import { assert, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { parseSarif } from "../core/parse-run.ts"
import { renderSarif } from "../core/review-run.ts"
import { TestFiles, testLayer } from "../layers/test/index.ts"
import { findingGuid, sampleRun } from "../layers/test/runs.ts"
import { InvalidResultFile, ReplyRejected } from "./errors.ts"
import { listFindings, replyToFinding } from "./result-file.ts"

const RESULT = ".review-history/20261213T073503Z-e688.sarif"
const NOW = Date.parse("2026-12-14T01:02:03.000Z")
const guid = findingGuid(0)
const agent = { name: "Copilot", kind: "agent" as const }

const layer = (text: string) => testLayer({ files: { [RESULT]: text } })

const writtenRun = Effect.gen(function* () {
  const files = yield* (yield* TestFiles).read
  const parsed = parseSarif(new TextDecoder().decode(files.get(RESULT)))
  assert(parsed.ok)

  return { run: parsed.run, names: [...files.keys()] }
})

describe("listFindings", () => {
  it.effect("結果ファイルの指摘を表示用の値にし、対応を求める数を数える", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.open).toBe(1)
      expect(list.findings.map((view) => [view.guid, view.file, view.startLine, view.state])).toStrictEqual([
        [guid, "src/app/main.c", 42, "open"]
      ])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("結果ファイルとして読めなければ、理由を返す", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(listFindings(RESULT))).toBeInstanceOf(InvalidResultFile)
    }).pipe(Effect.provide(layer("{")))
  )
})

describe("replyToFinding", () => {
  it.effect("今の時刻で返信を足し、同じ結果ファイルを置き換える", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW)
      const replied = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, text: "直した。", state: "fixed" })
      const { run, names } = yield* writtenRun

      const reply = { time: "2026-12-14T01:02:03.000Z", author: agent, text: "直した。", state: "fixed" }

      expect(replied).toStrictEqual({ open: 0, guid, reply })
      expect(names).toStrictEqual([RESULT])
      expect(run.findings).toStrictEqual([{ ...sampleRun.findings[0], replies: [reply] }])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("状態を変えない返信は、stateを書かない", () =>
    Effect.gen(function* () {
      const replied = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, text: "見た。" })

      expect(replied.reply).not.toHaveProperty("state")
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("書けない返信は理由を返し、結果ファイルを変えない", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(replyToFinding({ resultFile: RESULT, guid: findingGuid(9), author: agent, text: "x" }))
      const files = yield* (yield* TestFiles).read

      expect(error).toStrictEqual(
        new ReplyRejected({ file: RESULT, detail: `guid: 結果ファイルにこの指摘がありません(${findingGuid(9)})` })
      )
      expect(new TextDecoder().decode(files.get(RESULT))).toBe(renderSarif(sampleRun))
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )
})
