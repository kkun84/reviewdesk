import { describe, expect, it } from "@effect/vitest"
import { Effect, Ref } from "effect"
import { replyText } from "../core/finding-response.ts"
import { testLayer } from "../layers/test/index.ts"
import { findingGuid, sampleSarif } from "../layers/test/runs.ts"
import { FileStore } from "./ports.ts"
import { importReplies, loadRun, readResultText, replyToFinding } from "./result-file.ts"

const RESULT = ".review-history/20261213-073503-e688.reviewdesk.sarif"

const OWN = "この返信"

const OTHER = "別のプロセスの返信"

const reply = (text: string) =>
  replyToFinding({ resultFile: RESULT, guid: findingGuid(0), author: { name: "Copilot", kind: "agent" }, action: "comment", text })

const answeredWith = (text: string, seed: number) =>
  reply(text).pipe(Effect.andThen(readResultText(RESULT)), Effect.provide(testLayer({ files: { [RESULT]: sampleSarif }, entropy: [seed] })))

const storeWhereOtherProcessWritesAfterFirstRead = Effect.gen(function* () {
  const store = yield* FileStore
  const pending = yield* Ref.make([yield* answeredWith(OTHER, 1)])

  const write = Effect.flatMap(Ref.getAndSet(pending, []), (texts) =>
    Effect.forEach(texts, (text) => store.replace(RESULT, new TextEncoder().encode(text)))
  )

  return { ...store, read: (path: string) => Effect.tap(store.read(path), () => write) }
})

describe("読んでから書くまでの間に、別のプロセスが書いた返信", () => {
  it.effect.each([
    ["返信", Effect.asVoid(reply(OWN))],
    ["取り込み", Effect.flatMap(answeredWith(OWN, 2), (incoming) => Effect.asVoid(importReplies(RESULT, incoming)))]
  ] as const)("%sは、その返信を残して書く", ([, write]) =>
    Effect.gen(function* () {
      yield* Effect.provideServiceEffect(write, FileStore, storeWhereOtherProcessWritesAfterFirstRead)
      const { findings } = yield* loadRun(RESULT)

      expect(findings.flatMap(({ replies }) => replies.map((one) => replyText(one))).toSorted()).toStrictEqual([OWN, OTHER])
    }).pipe(Effect.provide(testLayer({ files: { [RESULT]: sampleSarif } })))
  )
})
