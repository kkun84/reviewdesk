import { assert, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { TestClock } from "effect/testing"
import { parseSarif } from "../core/parse-run.ts"
import { renderSarif } from "../core/review-run.ts"
import { TestFiles, testLayer } from "../layers/test/index.ts"
import { copyFile, interleaveBeforeRead } from "../layers/test/interleaved-store.ts"
import { findingGuid, replyFrom, sampleRun } from "../layers/test/runs.ts"
import { ClockBehind, ImportRejected, InvalidResultFile, MissingReplyText, ReplyRejected } from "./errors.ts"
import { importReplies, listFindings, readResultText, replyToFinding, saveReplyEdit } from "./result-file.ts"

const RESULT = ".review-history/20261213-073503-e688.reviewdesk.sarif"
const OTHER = ".review-history/20261213-073503-0002.reviewdesk.sarif"
const NOW = Date.parse("2026-12-14T01:02:03.000Z")
const guid = findingGuid(0)
const agent = { name: "Copilot", kind: "agent" as const }

const layer = (text: string) => testLayer({ files: { [RESULT]: text } })

const layerWithOther = (text: string, other = text) => testLayer({ files: { [RESULT]: text, [OTHER]: other } })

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

  it.effect("ワークスペースの今のファイルを読み、指摘の行が今どこにあるか、古い指摘かを付ける", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.findings.map((view) => view.anchor)).toStrictEqual([{ kind: "outdated" }])
    }).pipe(Effect.provide(testLayer({ files: { [RESULT]: renderSarif(sampleRun), "src/app/main.c": "int main(void) {}\n" } })))
  )

  it.effect("今のファイルが無ければ、ファイルが消えたとする", () =>
    Effect.gen(function* () {
      const list = yield* listFindings(RESULT)

      expect(list.findings.map((view) => view.anchor)).toStrictEqual([{ kind: "deleted" }])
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
      const replied = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, action: "complete", text: "直した。" })
      const { run, names } = yield* writtenRun

      const reply = replyFrom({
        id: "00010203-0405-4607-8809-0a0b0c0d0e0f",
        time: "2026-12-14T01:02:03.000Z",
        author: agent,
        action: "complete",
        text: "直した。"
      })

      expect(replied).toStrictEqual({ open: 0, guid, reply, run })
      expect(names).toStrictEqual([RESULT])
      expect(run.findings).toStrictEqual([{ ...sampleRun.findings[0], replies: [reply] }])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("状態を変えない返信の後も、対応を求める指摘の数を返す", () =>
    Effect.gen(function* () {
      const replied = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, action: "comment", text: "見た。" })

      expect(replied.open).toBe(1)
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("文の無い返信と理由の無い予定なしとしてのクローズは、文を求め、結果ファイルを変えない", () =>
    Effect.gen(function* () {
      const person = { name: "tanaka", kind: "person" as const }

      const errors = yield* Effect.all([
        Effect.flip(replyToFinding({ resultFile: RESULT, guid, author: person, action: "comment", text: " " })),
        Effect.flip(replyToFinding({ resultFile: RESULT, guid, author: person, action: "dismiss", text: "" }))
      ])

      const files = yield* (yield* TestFiles).read

      expect(errors).toStrictEqual([new MissingReplyText({ notPlanned: false }), new MissingReplyText({ notPlanned: true })])
      expect(new TextDecoder().decode(files.get(RESULT))).toBe(renderSarif(sampleRun))
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("書けない返信は理由を返し、結果ファイルを変えない", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(
        replyToFinding({ resultFile: RESULT, guid: findingGuid(9), author: agent, action: "comment", text: "x" })
      )

      const files = yield* (yield* TestFiles).read

      expect(error).toStrictEqual(
        new ReplyRejected({ file: RESULT, detail: `guid: 結果ファイルにこの指摘がありません(${findingGuid(9)})` })
      )
      expect(new TextDecoder().decode(files.get(RESULT))).toBe(renderSarif(sampleRun))
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )
})

describe("時計の遅れ", () => {
  it.effect("最後の返信より前の時刻に返信すると、時計の遅れとして理由を返し、結果ファイルを変えない", () =>
    Effect.gen(function* () {
      const request = { resultFile: RESULT, guid, author: agent, action: "comment", text: "x" } as const

      yield* TestClock.setTime(Date.parse("2027-01-02T00:00:00.000Z"))
      const { run } = yield* replyToFinding(request)
      yield* TestClock.setTime(Date.parse("2027-01-01T00:00:00.000Z"))

      expect(yield* Effect.flip(replyToFinding(request))).toStrictEqual(
        new ClockBehind({
          file: RESULT,
          detail:
            "返信の時刻(2027-01-01T00:00:00.000Z)が、この指摘の最後の返信の時刻(2027-01-02T00:00:00.000Z)より前です。時計が合っているかを確かめてください"
        })
      )
      expect((yield* writtenRun).run).toStrictEqual(run)
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )
})

describe("replyToFindingの途中で、他の書き込みが入った時", () => {
  const person = { name: "tanaka", kind: "person" as const }

  it.effect("人が予定なしとしてクローズしていたら、エージェントの完了を断り、人のクローズだけを残す", () =>
    Effect.gen(function* () {
      const { reply } = yield* replyToFinding({ resultFile: OTHER, guid, author: person, action: "dismiss", text: "対象外。" })

      const error = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, action: "complete", text: "直した。" }).pipe(
        interleaveBeforeRead(2, copyFile(OTHER, RESULT)),
        Effect.flip
      )

      const { run } = yield* writtenRun

      expect(error).toStrictEqual(new ReplyRejected({ file: RESULT, detail: "状態がnot_plannedの指摘は、openにだけ変えられます" }))
      expect(run.findings[0]?.replies).toStrictEqual([reply])
    }).pipe(Effect.provide(layerWithOther(renderSarif(sampleRun))))
  )

  it.effect("後の時刻の返信が入っていても、時刻を取り直して足し、両方の返信を残す", () =>
    Effect.gen(function* () {
      yield* TestClock.setTime(NOW + 1000)
      const other = yield* replyToFinding({ resultFile: OTHER, guid, author: person, action: "comment", text: "先に書いた。" })
      yield* TestClock.setTime(NOW)

      const replied = yield* replyToFinding({ resultFile: RESULT, guid, author: agent, action: "complete", text: "直した。" }).pipe(
        interleaveBeforeRead(2, Effect.andThen(TestClock.setTime(NOW + 2000), copyFile(OTHER, RESULT)))
      )

      const { run } = yield* writtenRun

      const reply = replyFrom({
        id: "10111213-1415-4617-9819-1a1b1c1d1e1f",
        time: "2026-12-14T01:02:05.000Z",
        author: agent,
        action: "complete",
        text: "直した。"
      })

      expect(replied).toStrictEqual({ open: 0, guid, reply, run })
      expect(run.findings[0]?.replies).toStrictEqual([other.reply, reply])
    }).pipe(Effect.provide(layerWithOther(renderSarif(sampleRun))))
  )
})

describe("saveReplyEdit", () => {
  const person = { name: "suzuki", kind: "person" as const }

  const commented = Effect.gen(function* () {
    yield* TestClock.setTime(NOW)
    const { reply } = yield* replyToFinding({ resultFile: RESULT, guid, author: person, action: "dismiss", text: "仕様どうり。" })

    return { resultFile: RESULT, guid, replyId: reply.id, editor: person }
  })

  it.effect("今の時刻で返信の文を書き換え、前の文を残して、同じ結果ファイルを置き換える", () =>
    Effect.gen(function* () {
      const request = yield* commented
      yield* TestClock.setTime(NOW + 1000)
      const edited = yield* saveReplyEdit({ ...request, text: "仕様どおり。" })
      const { run, names } = yield* writtenRun

      expect(edited).toStrictEqual({ open: 0, guid, reply: run.findings[0]?.replies[0], run })
      expect(edited.reply).toMatchObject({
        reason: "仕様どおり。",
        time: "2026-12-14T01:02:03.000Z",
        versions: [
          { time: "2026-12-14T01:02:03.000Z", text: "仕様どうり。" },
          { time: "2026-12-14T01:02:04.000Z", text: "仕様どおり。" }
        ]
      })
      expect(names).toStrictEqual([RESULT])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("最後の文と同じ時刻に編集すると、時計の遅れとして理由を返す", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(saveReplyEdit({ ...(yield* commented), text: "仕様どおり。" }))

      expect(error).toBeInstanceOf(ClockBehind)
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("途中で他の編集と返信が入っていたら、その後に編集し直し、書いた返信と実行を返す", () =>
    Effect.gen(function* () {
      const request = yield* commented
      yield* TestClock.setTime(NOW + 1000)
      yield* copyFile(RESULT, OTHER)
      yield* saveReplyEdit({ ...request, resultFile: OTHER, text: "仕様。" })
      const other = yield* replyToFinding({ resultFile: OTHER, guid, author: agent, action: "comment", text: "見た。" })

      const edited = yield* saveReplyEdit({ ...request, text: "仕様どおり。" }).pipe(
        interleaveBeforeRead(2, Effect.andThen(TestClock.setTime(NOW + 2000), copyFile(OTHER, RESULT)))
      )

      const { run } = yield* writtenRun

      expect(edited.reply).toMatchObject({
        reason: "仕様どおり。",
        versions: [
          { time: "2026-12-14T01:02:03.000Z", text: "仕様どうり。" },
          { time: "2026-12-14T01:02:04.000Z", text: "仕様。" },
          { time: "2026-12-14T01:02:05.000Z", text: "仕様どおり。" }
        ]
      })
      expect(edited.run).toStrictEqual(run)
      expect(run.findings[0]?.replies).toStrictEqual([edited.reply, other.reply])
    }).pipe(Effect.provide(layerWithOther(renderSarif(sampleRun))))
  )

  it.effect("理由を空にする編集と、ほかの人の返信の編集は、結果ファイルを変えずに断る", () =>
    Effect.gen(function* () {
      const request = yield* commented
      const before = yield* readResultText(RESULT)
      yield* TestClock.setTime(NOW + 1000)

      expect(yield* Effect.flip(saveReplyEdit({ ...request, text: "" }))).toStrictEqual(new MissingReplyText({ notPlanned: true }))
      expect(yield* Effect.flip(saveReplyEdit({ ...request, editor: agent, text: "x" }))).toStrictEqual(
        new ReplyRejected({ file: RESULT, detail: "この返信を編集できるのは、投稿したsuzukiだけです" })
      )
      expect(yield* readResultText(RESULT)).toBe(before)
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )
})

describe("readResultText", () => {
  it.effect("結果ファイルの文をそのまま返す", () =>
    Effect.gen(function* () {
      expect(yield* readResultText(RESULT)).toBe(renderSarif(sampleRun))
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("UTF-8として読めない結果ファイルは、理由を返す", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(readResultText(RESULT))).toStrictEqual(
        new InvalidResultFile({ file: RESULT, detail: "UTF-8として読めないバイト列があります" })
      )
    }).pipe(Effect.provide(testLayer({ files: { [RESULT]: new Uint8Array([0x7b, 0x82, 0xa0]) } })))
  )
})

describe("importReplies", () => {
  const reply = replyFrom({
    id: "00000103-0000-4000-8000-000000000000",
    time: "2026-12-14T01:02:03.000Z",
    author: { name: "tanaka", kind: "person" },
    action: "dismiss",
    text: "対象外。"
  })

  const [finding] = sampleRun.findings
  assert(finding !== undefined)
  const answered = renderSarif({ ...sampleRun, findings: [{ ...finding, replies: [reply] }] })

  it.effect("同じ実行の結果ファイルから返信を取り込み、足した数と対応を求める数を返す", () =>
    Effect.gen(function* () {
      const imported = yield* importReplies(RESULT, answered)
      const { run, names } = yield* writtenRun

      expect(imported).toStrictEqual({ imported: 1, open: 0, run })
      expect(names).toStrictEqual([RESULT])
      expect(run.findings.map((written) => written.replies)).toStrictEqual([[reply]])
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("取り込み済みの返信は足さない", () =>
    Effect.gen(function* () {
      const imported = yield* importReplies(RESULT, answered)
      const { run } = yield* writtenRun

      expect(imported).toStrictEqual({ imported: 0, open: 0, run })
    }).pipe(Effect.provide(layer(answered)))
  )

  it.effect("途中で同じ返信が取り込まれていたら、足した数を0とする", () =>
    Effect.gen(function* () {
      const imported = yield* importReplies(RESULT, answered).pipe(interleaveBeforeRead(2, copyFile(OTHER, RESULT)))

      const { run } = yield* writtenRun

      expect(imported).toStrictEqual({ imported: 0, open: 0, run })
      expect(run.findings.map((written) => written.replies)).toStrictEqual([[reply]])
    }).pipe(Effect.provide(layerWithOther(renderSarif(sampleRun), answered)))
  )

  it.effect("指摘の違う結果ファイルは理由を返し、手元の結果ファイルを変えない", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(importReplies(RESULT, renderSarif({ ...sampleRun, findings: [] })))
      const files = yield* (yield* TestFiles).read

      expect(error).toStrictEqual(
        new ImportRejected({
          file: RESULT,
          detail: "取り込む結果ファイル: 返信と状態のほかに、指摘、位置、文、スナップショットのどれかが手元の結果ファイルと違います"
        })
      )
      expect(new TextDecoder().decode(files.get(RESULT))).toBe(renderSarif(sampleRun))
    }).pipe(Effect.provide(layer(renderSarif(sampleRun))))
  )

  it.effect("手元の結果ファイルが読めなければ、理由を返す", () =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(importReplies(RESULT, answered))).toBeInstanceOf(InvalidResultFile)
    }).pipe(Effect.provide(layer("{")))
  )
})
