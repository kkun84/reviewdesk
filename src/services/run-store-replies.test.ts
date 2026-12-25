import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { replyText } from "../core/finding-response.ts"
import { renderSarif } from "../core/review-run.ts"
import { testLayer } from "../layers/test/index.ts"
import { findingGuid, sampleRun } from "../layers/test/runs.ts"
import { FileStore } from "./ports.ts"
import { importReplies, loadRun, readResultText, replyToFinding } from "./result-file.ts"
import { runStore } from "./run-store.ts"

const FILE_A = ".review-history/20261210-090000-0001.reviewdesk.sarif"

const FILE_B = ".review-history/20261210-090000-0002.reviewdesk.sarif"

describe("RunStore.writeと返信、取り込み", () => {
  it.effect("重なった返信と取り込みは、全て1回ずつ結果ファイルに残り、書いた実行をそのまま出す", () =>
    Effect.gen(function* () {
      const files = yield* FileStore
      const slowFiles = { ...files, read: (path: string) => Effect.tap(files.read(path), () => Effect.yieldNow) }
      const author = { name: "tanaka", kind: "person" } as const

      const reply = (file: string, text: string) =>
        replyToFinding({ resultFile: file, guid: findingGuid(0), author, action: "comment", text })

      yield* reply(FILE_B, "取り込む返信")
      const incoming = yield* readResultText(FILE_B)
      const store = runStore({ stamp: () => Effect.succeed(null), read: () => Effect.die("書いた実行だけを見る") })

      yield* Effect.all(
        [
          store.write(FILE_A, reply(FILE_A, "1つ目")),
          store.write(FILE_A, importReplies(FILE_A, incoming)),
          store.write(FILE_A, reply(FILE_A, "2つ目")),
          store.write(FILE_A, importReplies(FILE_A, incoming))
        ],
        { concurrency: "unbounded" }
      ).pipe(Effect.provideService(FileStore, slowFiles))

      const saved = yield* loadRun(FILE_A)

      expect(saved.findings.flatMap(({ replies }) => replies.map((one) => replyText(one))).toSorted()).toStrictEqual([
        "1つ目",
        "2つ目",
        "取り込む返信"
      ])
      expect(store.run(FILE_A)).toStrictEqual(saved)
    }).pipe(Effect.provide(testLayer({ files: { [FILE_A]: renderSarif(sampleRun), [FILE_B]: renderSarif(sampleRun) } })))
  )
})
