import { assert, describe, expect, it } from "vitest"
import { Effect } from "effect"
import { parseSarif } from "../../core/parse-run.ts"
import { renderSarif } from "../../core/review-run.ts"
import { FileStore } from "../../services/ports.ts"
import { sampleRun } from "../test/runs.ts"
import { inTemporaryStore } from "./temporary-store.ts"

const FOLDER = ".review-history"
const NAME = "20261213-073503-e688.swarm-review.sarif"
const RESULT = `${FOLDER}/${NAME}`
const WRITERS = 24
const READERS = 48
const PADDING = "あ".repeat(20_000)

const [finding] = sampleRun.findings

assert(finding !== undefined)

const messageOf = (at: number): string => `${at}番目の書き込み${PADDING}`

const variant = (at: number): string => renderSarif({ ...sampleRun, findings: [{ ...finding, message: messageOf(at) }] })

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)

const decode = (bytes: Uint8Array): string => new TextDecoder().decode(bytes)

const messagesOf = (text: string): ReadonlyArray<string> => {
  const parsed = parseSarif(text)

  return parsed.ok ? parsed.run.findings.map((one) => one.message) : [`読めません: ${parsed.reason}`]
}

const overlapped = Effect.gen(function* () {
  const store = yield* FileStore
  yield* store.replace(RESULT, encode(variant(0)))

  const writes = Effect.forEach(Array.from({ length: WRITERS }), (_, at) => store.replace(RESULT, encode(variant(at))), {
    concurrency: "unbounded"
  })

  const readers = Effect.forEach(Array.from({ length: READERS }), () => store.read(RESULT).pipe(Effect.map(decode)), {
    concurrency: "unbounded"
  })

  const [, reads] = yield* Effect.all([writes, readers], { concurrency: "unbounded" })

  return {
    reads,
    last: decode(yield* store.read(RESULT)),
    names: (yield* store.list(FOLDER)).map((entry) => entry.name)
  }
})

describe("nodeFileStoreLayerの並行した置換と読み込み", () => {
  it("同じ結果ファイルへの置換と読み込みが重なっても、読み込みは常に1回分の完全な結果ファイルを返す", async () => {
    const { reads } = await inTemporaryStore(overlapped)
    const allowed = Array.from({ length: WRITERS }, (_, at) => [messageOf(at)])

    expect(reads).toHaveLength(READERS)
    expect(allowed).toEqual(expect.arrayContaining(reads.map((text) => messagesOf(text))))
  })

  it("置換が全て終わると、最後の置換の完全な結果ファイルだけが残り、一時ファイルは残らない", async () => {
    const { last, names } = await inTemporaryStore(overlapped)

    expect(names).toStrictEqual([NAME])
    expect(messagesOf(last)).toStrictEqual([messageOf(WRITERS - 1)])
  })
})
