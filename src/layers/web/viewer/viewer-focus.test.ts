import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { OTHER_NAME, otherSarif, pickedFile } from "../../test/viewer-files.ts"
import { button, chooseFile, nameBox, openAnotherFile, pasteBox, replyBox, show, title } from "./testing/locators.ts"
import { Viewer } from "./viewer.ts"

const played = HtmlPlay.make(Viewer, { language: "ja" })

const withUnsavedReply = Effect.gen(function* () {
  const play = yield* played
  yield* play.change(chooseFile, { files: [pickedFile] })
  yield* play.type(replyBox, "書きかけ")
  yield* play.focus(replyBox)
  yield* play.change(openAnotherFile, { files: [new File([otherSarif], OTHER_NAME)] })

  return play
})

describe("Viewerで表示を切り替えた後にフォーカスが移る先(押したボタンが消えても、今どこにいるかが分かるようにする)", () => {
  it.effect("貼り付けた結果を表示すると、対象の見出しへ移る", () =>
    Effect.gen(function* () {
      const play = yield* played

      yield* play.type(pasteBox, otherSarif)
      yield* play.click(show)
      yield* play.expect(title).toBeFocused()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("結果ファイルを開くと、対象の見出しへ移る", () =>
    Effect.gen(function* () {
      const play = yield* played

      yield* play.change(chooseFile, { files: [pickedFile] })
      yield* play.expect(title).toBeFocused()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("貼り付けた文が結果として読めなければ、直せるように貼り付けた欄へ移る", () =>
    Effect.gen(function* () {
      const play = yield* played

      yield* play.type(pasteBox, "{}")
      yield* play.click(show)
      yield* play.expect(pasteBox).toBeFocused()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("保存していない返信を消すかの確認が出ると「このまま続ける」へ移り、戻ると開くボタンへ、消して開くと対象の見出しへ移る", () =>
    Effect.gen(function* () {
      const kept = yield* withUnsavedReply

      yield* kept.expect(button("このまま続ける")).toBeFocused()
      yield* kept.click(button("このまま続ける"))
      yield* kept.expect(openAnotherFile).toBeFocused()

      const discarded = yield* withUnsavedReply

      yield* discarded.click(button("消して開く"))
      yield* discarded.expect(title).toBeFocused()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("名前が無い時の案内の「名前を入力」を押すと、名前の欄へ移る", () =>
    Effect.gen(function* () {
      const play = yield* played

      yield* play.change(chooseFile, { files: [pickedFile] })
      yield* play.click(button("名前を入力"))
      yield* play.expect(nameBox).toBeFocused()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )
})
