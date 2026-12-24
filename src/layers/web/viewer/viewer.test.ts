import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { sampleSarif } from "../../test/runs.ts"
import { focused, nameBox, pasteBox, replyBox, show } from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { ReadClipboard, ViewerMessage } from "./viewer-model.ts"

const readClipboard = HtmlLocator.role("button", { name: "クリップボードから読み込んで表示" })

const exampleText = Locator.make(
  "placeholderのある欄(入力を始めると消え、色も薄いので使わない。書き方や押せない理由は、欄の外の文に書く)",
  (root) => Locator.attr("placeholder").all(root)
)

describe("Viewerで結果を読み込む", () => {
  it.effect("貼り付けたレビュー結果の題と最初のファイルの指摘を見せる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("heading", { name: "src" }))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
        .expect(Locator.text("変数名tmp2は役割が読み取れない。"))
        .toExist()
        .expect(HtmlLocator.role("link", { name: "42行目 警告" }))
        .toExist()
    })
  )

  it.effect("Reviewdeskの結果でない貼り付けは、貼り付けた欄に理由を結び付けて出し、貼り付けた中身を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.expect(pasteBox)
        .toHaveAttribute("aria-invalid", false)
        .type(pasteBox, "{}")
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("alert"))
        .toHaveText(/^Reviewdeskの結果として読み込めません: /u)
        .expect(HtmlLocator.role("alert"))
        .toHaveAttribute("id", "paste-invalid")
        .expect(pasteBox)
        .toHaveValue("{}")
        .expect(pasteBox)
        .toHaveAttributes({ "aria-invalid": "true", "aria-describedby": "paste-invalid paste-intro" })
    })
  )
})

describe("Viewerの入力欄", () => {
  it.effect("開始画面にも、名前と返信の欄があるレビューの画面にも、placeholderを使わない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.expect(pasteBox)
        .toExist()
        .expect(exampleText)
        .toBeAbsent()
        .type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(nameBox)
        .toExist()
        .expect(replyBox)
        .toExist()
        .expect(exampleText)
        .toBeAbsent()
    })
  )
})

describe("Viewerでクリップボードから読み込む", () => {
  it.effect("クリップボードから読んで表示でき、読めなかった時は欄に貼り付けるよう案内する", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.click(readClipboard)
        .expectExact(ReadClipboard.make())
        .resolve(ReadClipboard, ViewerMessage.FailedReadClipboard())
        .expect(HtmlLocator.role("alert"))
        .toHaveText("クリップボードを読み込めませんでした。下の欄に貼り付けてください。")
        .type(pasteBox, "{")
        .expect(HtmlLocator.role("alert"))
        .toBeAbsent()
        .click(readClipboard)
        .resolve(ReadClipboard, ViewerMessage.ReadClipboard({ text: sampleSarif }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
    })
  )

  it.effect("クリップボードの中身がReviewdeskの結果でなければ、読んだ中身を欄に残して理由を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.click(readClipboard)
        .resolve(ReadClipboard, ViewerMessage.ReadClipboard({ text: "メモ" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(pasteBox)
        .toHaveValue("メモ")
        .expect(HtmlLocator.role("alert"))
        .toExist()
    })
  )
})
