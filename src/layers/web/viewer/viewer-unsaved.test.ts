import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { findingGuid, sampleSarif } from "../../test/runs.ts"
import { OTHER_NAME, otherSarif, pickedFile, replied, replyTo } from "../../test/viewer-files.ts"
import { button, focused, importFile, nameBox, openAnotherFile, pasteBox, replyBox, show, text, title } from "./testing/locators.ts"
import { pastedScene, startScene } from "./testing/scenes.ts"
import { CopyText, ExpireCopyNotice, LEAVE_GUARD, ReadResultFile, StampReply } from "./viewer-commands.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

const guid = findingGuid(0)
const time = "2026-12-13T01:00:00.000Z"
const notSaved = text("返信はこのページの中だけにあります。レビュー結果をダウンロードするかコピーして保存してください。")
const question = text(`ダウンロードもコピーもしていない返信と、書きかけの返信は消えます。${OTHER_NAME}を開きますか?`)

const stamped = (id: string) => ViewerMessage.Stamped({ id, guid, action: "complete", time })

describe("Viewerで未保存の返信を守る", () => {
  it.effect("書きかけの返信か、コピーしていない返信がある間だけ、ページを離れる前に確認する", () =>
    Effect.gen(function* () {
      const s = yield* startScene

      expect(s.subscriptions).toStrictEqual([])

      s.type(pasteBox, sampleSarif).click(show).resolve(HtmlCommand.Focus, focused).type(nameBox, "suzuki")
      expect(s.subscriptions).toStrictEqual([])

      s.type(replyBox, " ")
      expect(s.subscriptions).toStrictEqual([])

      s.type(replyBox, "直す。")
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

      s.click(button("返信")).resolve(
        StampReply,
        ViewerMessage.Stamped({ id: "00000108-0000-4000-8000-000000000000", guid, action: "comment", time })
      )
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

      s.click(button("表をコピー")).resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Table(), revision: 1 }))
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

      s.click(button("レビュー結果をコピー"))
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result(), revision: 1 }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
      expect(s.subscriptions).toStrictEqual([])
    })
  )

  it.effect(
    "コピーしていない返信がある時は、別のレビュー結果を選んで読めた後に、開くファイルの名前を見せて確かめ、続けるか消して開くかを選べる",
    () =>
      Effect.gen(function* () {
        const s = yield* pastedScene(sampleSarif)

        s.type(nameBox, "suzuki")
          .click(button("完了としてクローズ"))
          .resolve(StampReply, stamped("00000109-0000-4000-8000-000000000000"))
          .change(openAnotherFile, { files: [pickedFile] })
          .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
          .resolve(HtmlCommand.Focus, focused)
          .expect(question)
          .toHaveAttribute("role", "alert")
          .expect(notSaved)
          .toBeAbsent()
          .click(button("このまま続ける"))
          .resolve(HtmlCommand.Focus, focused)
          .expect(question)
          .toBeAbsent()
          .expect(notSaved)
          .toExist()
          .expect(button("再オープン"))
          .toExist()
          .change(openAnotherFile, { files: [pickedFile] })
          .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
          .resolve(HtmlCommand.Focus, focused)
          .click(button("消して開く"))
          .resolve(HtmlCommand.Focus, focused)
          .expect(title)
          .toHaveText("lib/util.c, src")
      })
  )

  it.effect("書きかけの返信がある時も、別のレビュー結果を開く前に確認し、確認する間は今の表示を残す", () =>
    Effect.gen(function* () {
      const s = yield* pastedScene(sampleSarif)

      s.type(replyBox, "書きかけ")
        .change(openAnotherFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(question)
        .toExist()
        .expect(title)
        .toHaveText("src")
        .expect(replyBox)
        .toHaveValue("書きかけ")
    })
  )
})

describe("Viewerで、コピーが終わる前に中身が変わった時に未保存の返信を守る", () => {
  const close = button("完了としてクローズ")
  const copyResult = button("レビュー結果をコピー")
  const target = CopyTarget.Result()

  const copying = Effect.map(pastedScene(sampleSarif), (s) =>
    s
      .type(nameBox, "suzuki")
      .click(copyResult)
      .expectExact(CopyText.make({ text: sampleSarif, target, revision: 0 }))
      .keepPending(CopyText)
  )

  it.effect("返信した時は、返信する前の中身をコピーし終えても、返信を未保存のまま扱う", () =>
    Effect.gen(function* () {
      const s = yield* copying

      s.click(close)
        .resolve(StampReply, stamped("0000010b-0000-4000-8000-000000000000"))
        .resolve(CopyText, ViewerMessage.Copied({ target, revision: 0 }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
        .expect(notSaved)
        .toExist()
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])
    })
  )

  it.effect("返信を取り込んだ時は未保存のまま扱い、取り込む返信が無かった時はコピーした中身と同じなので保存済みにする", () =>
    Effect.gen(function* () {
      const s = yield* copying

      s.change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: replied, purpose: "import" }))
        .resolve(CopyText, ViewerMessage.Copied({ target, revision: 0 }))
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

      s.click(copyResult)
        .expectHas(CopyText.make({ text: replied, target, revision: 1 }))
        .keepPending(CopyText)
        .change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: replied, purpose: "import" }))
        .resolve(CopyText, ViewerMessage.Copied({ target, revision: 1 }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
      expect(s.subscriptions).toStrictEqual([])
    })
  )

  it.effect("別の結果ファイルを開いた時は、前の結果をコピーし終えても、開いた結果への返信を未保存のまま扱う", () =>
    Effect.gen(function* () {
      const s = yield* pastedScene(sampleSarif)
      const first = "0000010c-0000-4000-8000-000000000000"

      s.type(nameBox, "suzuki")
        .click(close)
        .resolve(StampReply, stamped(first))
        .click(copyResult)
        .expectExact(CopyText.make({ text: replyTo(sampleSarif, first, "complete", "suzuki", ""), target, revision: 1 }))
        .keepPending(CopyText)
        .change(openAnotherFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: sampleSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .click(button("消して開く"))
        .resolve(HtmlCommand.Focus, focused)
        .type(nameBox, "suzuki")
        .click(close)
        .resolve(StampReply, stamped("0000010d-0000-4000-8000-000000000000"))
        .resolve(CopyText, ViewerMessage.Copied({ target, revision: 1 }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])
    })
  )
})
