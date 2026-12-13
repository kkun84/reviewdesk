import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Component } from "effect/ui"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { sampleRun, toRun } from "../../test/runs.ts"
import { CopySarif, DownloadSarif, ReadRun, Viewer, ViewerMessage } from "./viewer.ts"

const sarif = renderSarif(sampleRun)
const file = new File([sarif], "run.sarif", { type: "application/sarif+json" })
const chooser = HtmlLocator.label("SARIFファイルを選ぶ")
const pasteBox = HtmlLocator.role("textbox", { name: "SARIFを貼り付ける" })

describe("Viewerで結果を読み込む", () => {
  it.effect("選んだファイルを読み、実行の概要と最初のファイルの指摘を見せる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.change(chooser, { files: [file] })
        .expectExact(ReadRun.make({ file }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("run.sarifを読み込んでいます…")
        .resolve(ReadRun, ViewerMessage.ReadRun({ name: "run.sarif", text: sarif }))
        .expect(HtmlLocator.role("heading", { name: "run.sarif" }))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
        .expect(Locator.text("変数名tmp2は役割が読み取れない。"))
        .toExist()
        .expect(Locator.text("(記録された位置がこのファイルの外です: 42行目)"))
        .toExist()
    })
  )

  it.effect("読めないファイルなら、理由を出して選び直せるようにする", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.change(chooser, { files: [file] })
        .resolve(ReadRun, ViewerMessage.FailedReadRun({ name: "run.sarif" }))
        .expect(HtmlLocator.role("alert"))
        .toHaveText("run.sarifを読み込めませんでした。")
        .expect(chooser)
        .toExist()
    })
  )

  it.effect("貼り付けたSARIFを見せ、別の結果を開くと最初の画面に戻る", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(HtmlLocator.role("button", { name: "表示する" }))
        .expect(HtmlLocator.role("heading", { name: "review.sarif" }))
        .toExist()
        .click(HtmlLocator.role("button", { name: "別の結果を開く" }))
        .expect(pasteBox)
        .toHaveValue("")
    })
  )

  it.effect("swarm-reviewの結果でない貼り付けは、理由を出して貼り付けた中身を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, "{}")
        .click(HtmlLocator.role("button", { name: "表示する" }))
        .expect(HtmlLocator.role("alert"))
        .toExist()
        .expect(pasteBox)
        .toHaveValue("{}")
    })
  )
})

describe("Viewerで差分のレビューを見る", () => {
  it.effect("変更前と変更後の行を並べ、変更後の行の指摘の範囲に印を付ける", () =>
    Effect.gen(function* () {
      const diffSarif = renderSarif(
        toRun({
          kind: "diff",
          successful: true,
          criteria: ["naming"],
          files: ["a.c"],
          statuses: ["modified"],
          findings: [{ criterion: 0, file: 0, level: "error", message: "名前が曖昧。", startLine: 1, lines: 0, startColumn: 4, width: 5 }]
        })
      )

      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, diffSarif)
        .click(HtmlLocator.role("button", { name: "表示する" }))
        .expect(Locator.text("// before/a.c"))
        .toExist()
        .expect(Locator.tag("mark"))
        .toHaveText("after")
        .expect(Locator.text("名前が曖昧。"))
        .toExist()
    })
  )
})

describe("Viewerから結果を持ち出す", () => {
  it.effect("コピーできた時は知らせ、できなかった時はSARIFを選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const copy = HtmlLocator.role("button", { name: "SARIFをコピー" })

      s.type(pasteBox, sarif)
        .click(HtmlLocator.role("button", { name: "表示する" }))
        .click(copy)
        .expectExact(CopySarif.make({ text: sarif }))
        .resolve(CopySarif, ViewerMessage.CopiedSarif())
        .expect(HtmlLocator.role("status"))
        .toHaveText("コピーしました。")
        .click(copy)
        .resolve(CopySarif, ViewerMessage.FailedCopySarif())
        .expect(HtmlLocator.role("textbox", { name: "SARIFの中身" }))
        .toHaveValue(sarif)
    })
  )

  it.effect("ダウンロードは、読み込んだ時の名前と中身でSARIFのファイルを渡す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.change(chooser, { files: [file] })
        .resolve(ReadRun, ViewerMessage.ReadRun({ name: "run.sarif", text: sarif }))
        .click(HtmlLocator.role("button", { name: "SARIFをダウンロード" }))
        .expectExact(DownloadSarif.make({ name: "run.sarif", text: sarif }))
        .resolve(DownloadSarif, Component.noop)
    })
  )
})
