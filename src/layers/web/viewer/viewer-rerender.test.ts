import { assert, describe, expect, it } from "@effect/vitest"
import { Effect, Predicate } from "effect"
import { TestClock } from "effect/testing"
import type { View } from "effect/ui"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { Locator, TestHost } from "effect/ui/testing"
import { SECOND_FINDING, severalSarif } from "../../test/viewer-files.ts"
import { button, nameBox, nth, pasteBox, replyBox, show, text } from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { CopyTarget, isLoaded, load, ViewerMessage, type Loaded } from "./viewer-model.ts"

const inFinding = (at: number, locator: Locator.Locator): Locator.Locator => Locator.inside(nth(HtmlLocator.role("article"), at), locator)

const close = button("完了としてクローズ")
const reply = button("返信")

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

  it.effect("修正案をコピーした知らせは、コピーした指摘だけに出て、少し後に消える", () =>
    Effect.gen(function* () {
      const play = yield* opened
      const status = HtmlLocator.role("status")

      play.root.send(ViewerMessage.Copied({ target: CopyTarget.Fix({ guid: SECOND_FINDING }) }))
      yield* play.expect(inFinding(1, status)).toHaveText("コピーしました。")
      yield* play.expect(inFinding(0, status)).toHaveText("")
      yield* TestClock.adjust("4 seconds")
      yield* play.expect(inFinding(1, status)).toHaveText("")
    }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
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

type Drawn = View.Element<unknown>

const elementsIn = (node: View.Node<unknown>): ReadonlyArray<Drawn> =>
  Predicate.isTagged(node, "Element") ? [node, ...node.children.flatMap((child) => elementsIn(child))] : []

const hasClass = (node: View.Node<unknown>, name: string): boolean =>
  Predicate.isTagged(node, "Element") && (node.attrs["class"] ?? "").split(" ").includes(name)

const rebuiltAfter = (change: Partial<Loaded>) => {
  const loaded = load(severalSarif)
  assert(isLoaded(loaded))
  const store = { lazy: undefined }

  const draw = (model: Loaded) => elementsIn(Viewer.view(model, { language: "ja" }, undefined, undefined, undefined, undefined, store))

  const before = new Set(draw(loaded))
  const after = draw({ ...loaded, ...change })

  const rebuilt = (isPart: (node: Drawn) => boolean): string => {
    const shown = after.filter((node) => isPart(node))

    return `${shown.filter((node) => !before.has(node)).length}/${shown.length}`
  }

  return {
    side: rebuilt((node) => node.tag === "aside"),
    fileHead: rebuilt((node) => hasClass(node, "file-head")),
    codeRows: rebuilt((node) => node.tag === "tr" && node.children.some((cell) => hasClass(cell, "code"))),
    fixes: rebuilt((node) => hasClass(node, "fix")),
    findings: rebuilt((node) => node.tag === "article")
  }
}

describe("Viewerで入力した時に作り直す範囲", () => {
  it("返信を入力すると、その指摘だけを作り直し、一覧、見出し、コードの行、修正案、他の指摘は作り直さない", () => {
    expect(rebuiltAfter({ drafts: { [SECOND_FINDING]: "直す。" } })).toStrictEqual({
      side: "0/1",
      fileHead: "0/1",
      codeRows: "0/212",
      fixes: "0/2",
      findings: "1/2"
    })
  })

  it("名前を入力すると、指摘だけを作り直し、一覧、見出し、コードの行、修正案は作り直さない", () => {
    expect(rebuiltAfter({ author: "suzuki" })).toStrictEqual({
      side: "0/1",
      fileHead: "0/1",
      codeRows: "0/212",
      fixes: "0/2",
      findings: "2/2"
    })
  })
})
