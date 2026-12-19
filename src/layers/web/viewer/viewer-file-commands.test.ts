import { assert, describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlFiles } from "effect/ui/html"
import { TestFiles } from "effect/ui/html/testing"
import { sampleSarif } from "../../test/runs.ts"
import { FileProblem } from "./file-io.ts"
import { DownloadResult, ReadResultFile, ViewerMessage } from "./viewer-model.ts"

const NAME = "20261211-081300.reviewdesk.sarif"
const resultFile = new File([sampleSarif], NAME)

describe("Viewerのファイルの読み書き", () => {
  it.effect("ファイルをUTF-8として読み、読めないバイト列があれば読めないと返す", () =>
    Effect.gen(function* () {
      const read = yield* ReadResultFile.make({ file: resultFile, purpose: "open" }).effect

      const broken = yield* ReadResultFile.make({ file: new File([new Uint8Array([0x7b, 0x82, 0xa0])], "a.sarif"), purpose: "import" })
        .effect

      expect([read, broken]).toStrictEqual([
        ViewerMessage.ReadFile({ name: NAME, text: sampleSarif, purpose: "open" }),
        ViewerMessage.FailedReadFile({ problem: FileProblem.NotUtf8({ name: "a.sarif" }), purpose: "import" })
      ])
    })
  )

  it.effect("レビュー結果を、BOMの無いUTF-8のファイルとして、渡した名前でダウンロードする", () =>
    Effect.gen(function* () {
      yield* DownloadResult.make({ text: sampleSarif, name: NAME }).effect
      const [file] = yield* TestFiles.downloads
      assert(file !== undefined)

      expect([file.name, yield* HtmlFiles.readAsBytes(file)]).toStrictEqual([NAME, new TextEncoder().encode(sampleSarif)])
    }).pipe(Effect.provide(TestFiles.layer))
  )
})
