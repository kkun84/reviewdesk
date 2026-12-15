import { describe, it } from "@effect/vitest"
import { Effect, Result } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { addReply, findingViews } from "../../../core/replies.ts"
import { renderSarif } from "../../../core/review-run.ts"
import { findingGuid, sampleRun } from "../../test/runs.ts"
import { Viewer } from "./viewer.ts"
import { CopyTarget, CopyText, StampReply, ViewerMessage } from "./viewer-model.ts"

const sarif = renderSarif(sampleRun)
const guid = findingGuid(0)
const time = "2026-12-13T01:00:00.000Z"
const pasteBox = HtmlLocator.role("textbox", { name: "レビュー結果を貼り付ける" })
const nameBox = HtmlLocator.role("textbox", { name: "あなたの名前" })
const replyBox = HtmlLocator.role("textbox", { name: "返信" })
const button = (name: string) => HtmlLocator.role("button", { name })
const show = button("表示する")

describe("Viewerで指摘に対応する", () => {
  it.effect("名前を入れるまでは返信も状態の変更もできず、予定なしとしてクローズする時は理由を書くまで押せない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(show)
        .expect(Locator.text("返信するには、上の欄に名前を入れてください。"))
        .toExist()
        .expect(button("完了としてクローズ"))
        .toBeDisabled()
        .type(nameBox, "suzuki")
        .expect(Locator.text("返信するには、上の欄に名前を入れてください。"))
        .toBeAbsent()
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

  it.effect("予定なしとしてクローズすると、理由が返信として残り、対応が要る指摘が減り、コピーするレビュー結果に入る", () =>
    Effect.gen(function* () {
      const reply = { time, author: { name: "suzuki", kind: "person" as const }, text: "仕様どおり。", state: "not_planned" as const }
      const updated = Result.getOrThrow(addReply(sarif, guid, reply)).text
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(show)
        .expect(Locator.text("対応が要る指摘 1件"))
        .toExist()
        .type(nameBox, " suzuki ")
        .type(replyBox, " 仕様どおり。 ")
        .click(button("予定なしとしてクローズ"))
        .expectExact(StampReply.make({ guid, action: "not_planned" }))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "not_planned", time }))
        .expect(Locator.text("対応が要る指摘 0件"))
        .toExist()
        .expect(Locator.text("仕様どおり。"))
        .toExist()
        .expect(replyBox)
        .toHaveValue("")
        .expect(button("再オープン"))
        .toExist()
        .expect(Locator.text("返信はこのページの中だけにあります。レビュー結果をコピーして持ち帰ってください。"))
        .toExist()
        .click(button("レビュー結果をコピー"))
        .expectExact(CopyText.make({ text: updated, target: CopyTarget.Result() }))
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result() }))
        .expect(Locator.text("返信はこのページの中だけにあります。レビュー結果をコピーして持ち帰ってください。"))
        .toBeAbsent()
    })
  )

  it.effect("完了としてクローズした指摘は、再オープンできる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(show)
        .type(nameBox, "suzuki")
        .click(button("完了としてクローズ"))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "completed", time }))
        .expect(button("完了としてクローズ"))
        .toBeAbsent()
        .click(button("再オープン"))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "open", time: "2026-12-13T02:00:00.000Z" }))
        .expect(button("完了としてクローズ"))
        .toExist()
        .expect(Locator.text("対応が要る指摘 1件"))
        .toExist()
    })
  )
})

describe("Viewerで表をコピーする", () => {
  it.effect("表をコピーするとExcelに貼れるタブ区切りの一覧を渡し、できなかった時は表を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const table = toTsv(findingTable(findingViews(sampleRun)))
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(show)
        .click(button("表をコピー"))
        .expectExact(CopyText.make({ text: table, target: CopyTarget.Table() }))
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Table() }))
        .expect(HtmlLocator.role("textbox", { name: "表の中身" }))
        .toHaveValue(table)
    })
  )
})
