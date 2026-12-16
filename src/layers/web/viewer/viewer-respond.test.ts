import { describe, expect, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { addReply } from "../../../core/replies.ts"
import { findingGuid, sampleSarif } from "../../test/runs.ts"
import { button, focused, nameBox, nth, pasteBox, replyBox, show, text } from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { CopyText, ExpireCopyNotice, StampReply } from "./viewer-commands.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

const guid = findingGuid(0)
const time = "2026-12-13T01:00:00.000Z"
const needName = text("返信するには、名前を入れてください。 名前を入れる")
const needReason = text("「予定なしとしてクローズ」には、理由を書きます。")
const notSaved = text("返信はこのページの中だけにあります。レビュー結果をコピーして持ち帰ってください。")

describe("Viewerで指摘に対応する", () => {
  it.effect("名前を入れるまでは返信も状態の変更もできず、予定なしとしてクローズする時は理由を書くまで押せない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(needName)
        .toExist()
        .expect(replyBox)
        .toHaveAttribute("aria-describedby", `hint-${guid}`)
        .expect(button("完了としてクローズ"))
        .toBeDisabled()
        .type(nameBox, "suzuki")
        .expect(needName)
        .toBeAbsent()
        .expect(needReason)
        .toHaveAttribute("id", `hint-${guid}`)
        .expect(button("完了としてクローズ"))
        .toBeDisabled(false)
        .expect(button("予定なしとしてクローズ"))
        .toBeDisabled()
        .expect(button("返信"))
        .toBeDisabled()
        .type(replyBox, "仕様どおり。")
        .expect(button("予定なしとしてクローズ"))
        .toBeDisabled(false)
    })
  )

  it.effect("名前が無い時の案内の「名前を入れる」で、名前の欄に移る", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .click(button("名前を入れる"))
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, focused)

      expect(s.pending).toStrictEqual([])
    })
  )
})

describe("Viewerで指摘の状態を変える", () => {
  it.effect("予定なしとしてクローズすると、理由が返信として残り、対応が要る指摘が減り、コピーするレビュー結果に入る", () =>
    Effect.gen(function* () {
      const reply = { time, author: { name: "suzuki", kind: "person" as const }, text: "仕様どおり。", state: "not_planned" as const }
      const updated = Result.getOrThrow(addReply(sampleSarif, guid, reply)).text
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(text("対応が要る指摘1件"))
        .toExist()
        .expect(button("main.c 1 対応済み"))
        .toBeAbsent()
        .type(nameBox, " suzuki ")
        .type(replyBox, " 仕様どおり。 ")
        .click(button("予定なしとしてクローズ"))
        .expectExact(StampReply.make({ guid, action: "not_planned" }))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "not_planned", time }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(text("対応が要る指摘0件"))
        .toExist()
        .expect(button("main.c 1 対応済み"))
        .toExist()
        .expect(text("仕様どおり。"))
        .toExist()
        .expect(text("suzuki · 2026-12-13 10:00 · 予定なしとしてクローズした"))
        .toExist()
        .expect(nth(HtmlLocator.role("time"), 1))
        .toHaveAttribute("datetime", time)
        .expect(replyBox)
        .toHaveValue("")
        .expect(replyBox)
        .toHaveAttribute("aria-describedby", false)
        .expect(needReason)
        .toBeAbsent()
        .expect(button("再オープン"))
        .toExist()
        .expect(notSaved)
        .toExist()
        .click(button("レビュー結果をコピー"))
        .expectExact(CopyText.make({ text: updated, target: CopyTarget.Result() }))
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result() }))
        .expect(notSaved)
        .toBeAbsent()
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
    })
  )

  it.effect("完了としてクローズした指摘は、再オープンできる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .type(nameBox, "suzuki")
        .click(button("完了としてクローズ"))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "completed", time }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(button("完了としてクローズ"))
        .toBeAbsent()
        .expect(HtmlLocator.role("link", { name: "420行目 警告 クローズ(完了)" }))
        .toExist()
        .click(button("再オープン"))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "open", time: "2026-12-13T02:00:00.000Z" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(button("完了としてクローズ"))
        .toExist()
        .expect(HtmlLocator.role("link", { name: "420行目 警告" }))
        .toExist()
        .expect(text("対応が要る指摘1件"))
        .toExist()
    })
  )
})
