import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { TestClock } from "effect/testing"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { severalSarif } from "../../test/viewer-files.ts"
import { button, nameBox, nth, pasteBox, replyBox, show, text } from "./testing/locators.ts"
import { Viewer } from "./viewer.ts"
import { Clipboard } from "./viewer-commands.ts"

const inFinding = (at: number, locator: Locator.Locator): Locator.Locator => Locator.inside(nth(HtmlLocator.role("article"), at), locator)

const close = button("完了としてクローズ")
const reply = button("返信")

const writable = { readText: () => Promise.resolve(""), writeText: () => Promise.resolve() }

const opened = Effect.gen(function* () {
  const play = yield* HtmlPlay.make(Viewer, { language: "ja" })
  yield* play.type(pasteBox, severalSarif)
  yield* play.click(show)

  return play
})

describe("Viewerの描き直し", () => {
  it.effect("名前を入力すると全ての指摘のボタンを押せるようになり、消すと押せなくなる", () =>
    Effect.gen(function* () {
      const play = yield* opened

      yield* play.type(nameBox, "suzuki")
      yield* play.expect(inFinding(0, close)).toBeDisabled(false)
      yield* play.expect(inFinding(1, close)).toBeDisabled(false)
      yield* play.type(nameBox, "")
      yield* play.expect(inFinding(0, close)).toBeDisabled()
      yield* play.expect(inFinding(1, close)).toBeDisabled()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("返信の下書きは入力した指摘だけに入り、ファイルを切り替えて戻っても残る", () =>
    Effect.gen(function* () {
      const play = yield* opened

      yield* play.type(nameBox, "suzuki")
      yield* play.type(inFinding(1, replyBox), "直す。")
      yield* play.expect(inFinding(0, reply)).toBeDisabled()
      yield* play.expect(inFinding(1, reply)).toBeDisabled(false)
      yield* play.click(button(/^b\.c/u))
      yield* play.expect(text("// after/b.c")).toExist()
      yield* play.expect(text("// after/a.c")).toBeAbsent()
      yield* play.expect(replyBox).toHaveValue("")
      yield* play.expect(button(/^b\.c/u)).toHaveAttribute("aria-current", "true")
      yield* play.click(button(/^a\.c/u))
      yield* play.expect(text("// after/a.c")).toExist()
      yield* play.expect(inFinding(0, replyBox)).toHaveValue("")
      yield* play.expect(inFinding(1, replyBox)).toHaveValue("直す。")
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("開いた、指摘の無い部分は、ファイルを切り替えて戻っても、指摘をクローズしても、開いたまま", () =>
    Effect.gen(function* () {
      const play = yield* opened
      const fold = button(/^(非表示\d+行|折りたたみ)$/u)

      yield* play.expect(fold).toHaveAttribute("aria-expanded", "false")
      yield* play.click(fold)
      yield* play.expect(fold).toHaveAttribute("aria-expanded", "true")
      yield* play.expect(fold).toBeFocused()
      yield* play.click(button(/^b\.c/u))
      yield* play.expect(fold).toHaveAttribute("aria-expanded", "false")
      yield* play.click(button(/^a\.c/u))
      yield* play.expect(fold).toHaveAttribute("aria-expanded", "true")
      yield* play.type(nameBox, "suzuki")
      yield* play.click(inFinding(0, close))
      yield* play.expect(inFinding(0, Locator.className("state"))).toHaveText("クローズ(完了)")
      yield* play.expect(fold).toHaveAttribute("aria-expanded", "true")
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )

  it.effect("修正案をコピーした知らせは、コピーした指摘だけに出て、少し後に消える", () =>
    Effect.gen(function* () {
      const play = yield* opened
      const status = HtmlLocator.role("status")

      yield* play.click(inFinding(1, button("修正案の行をコピー")))
      yield* play.expect(inFinding(1, status)).toHaveText("コピーしました。")
      yield* play.expect(inFinding(0, status)).toHaveText("")
      yield* TestClock.adjust("4 seconds")
      yield* play.expect(inFinding(1, status)).toHaveText("")
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(TestHost.layer(), Layer.succeed(Clipboard, writable))))
  )

  it.effect("指摘をクローズすると、その指摘の状態、指摘へのリンク、一覧の件数と印が変わり、他の指摘の下書きは残る", () =>
    Effect.gen(function* () {
      const play = yield* opened

      yield* play.type(nameBox, "suzuki")
      yield* play.type(inFinding(1, replyBox), "書きかけ")
      yield* play.click(inFinding(0, close))
      yield* play.expect(inFinding(0, Locator.className("state"))).toHaveText("クローズ(完了)")
      yield* play.expect(inFinding(1, Locator.className("state"))).toHaveText("オープン")
      yield* play.expect(inFinding(1, replyBox)).toHaveValue("書きかけ")
      yield* play.expect(HtmlLocator.role("link", { name: "1行目 警告 クローズ(完了)" })).toExist()
      yield* play.expect(text("要対応の指摘2件")).toExist()
      yield* play.expect(button("a.c 2")).toExist()
      yield* play.click(inFinding(1, close))
      yield* play.expect(button("a.c 2 対応済み")).toExist()
      yield* play.expect(text("要対応の指摘1件")).toExist()
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )
})

const notSaved = text("返信はこのページの中だけにあります。レビュー結果をダウンロードするかコピーして保存してください。")

describe("Viewerの、返信を保存していないことの知らせ", () => {
  it.effect("スクリーンリーダーが読み上げられるように、返信する前からあるrole=statusの要素の中に出る", () =>
    Effect.gen(function* () {
      const play = yield* opened
      const placed = HtmlLocator.role("status").all(play.root.container)
      const inPlaced = () => placed.some((place) => notSaved.all(place).length === 1)

      yield* play.expect(notSaved).toBeAbsent()
      yield* play.type(nameBox, "suzuki")
      yield* play.click(inFinding(0, close))
      yield* play.expect(notSaved).toExist()
      expect(inPlaced()).toBe(true)

      yield* play.click(button("レビュー結果をコピー"))
      yield* play.expect(notSaved).toBeAbsent()
      yield* play.click(inFinding(1, close))
      yield* play.expect(notSaved).toExist()
      expect(inPlaced()).toBe(true)
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(TestHost.layer(), Layer.succeed(Clipboard, writable))))
  )
})
