import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { Component } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlScene } from "effect/ui/html/testing"
import {
  CHOSEN_NAME,
  CHOSEN_TEXT,
  DEFAULT_NAME,
  FIRST_FINDING,
  ofOtherRun,
  OTHER_NAME,
  otherSarif,
  pickedFile,
  replied,
  REPLY_TIME,
  replyTo
} from "../../test/viewer-files.ts"
import { Locator } from "effect/ui/testing"
import {
  alert,
  button,
  chooseFile,
  downloadButton,
  focused,
  headerStatus,
  importFile,
  nameBox,
  pasteBox,
  replyBox,
  show,
  text,
  title
} from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { DownloadResult, LEAVE_GUARD, ReadResultFile, StampReply, ViewerMessage } from "./viewer-model.ts"

const opened = (s: HtmlScene.Steps<typeof Viewer>, shown: string = CHOSEN_TEXT) =>
  s
    .change(chooseFile, { files: [pickedFile] })
    .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: CHOSEN_NAME, text: shown, purpose: "open" }))
    .resolve(HtmlCommand.Focus, focused)

describe("Viewerで別の結果ファイルから返信を取り込む", () => {
  it.effect("同じ実行の結果ファイルの返信を合わせ、取り込んだ数を知らせ、持ち帰っていない返信として扱う", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      opened(s)
        .change(importFile, { files: [pickedFile] })
        .expectExact(ReadResultFile.make({ file: pickedFile, purpose: "import" }))
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: replied, purpose: "import" }))
        .expect(headerStatus)
        .toHaveText(`${OTHER_NAME}から返信を1件取り込みました。`)
        .expect(text("直しました。"))
        .toExist()
        .expect(text("返信はこのページの中だけにあります。レビュー結果をダウンロードするかコピーして持ち帰ってください。"))
        .toExist()
      expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

      s.click(downloadButton)
        .expectExact(DownloadResult.make({ text: replied, name: CHOSEN_NAME }))
        .resolve(DownloadResult, Component.noop)
      expect(s.subscriptions).toStrictEqual([])
    })
  )

  it.effect("別の実行の結果ファイルは取り込まず、理由を出して今の表示を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const otherRun = ofOtherRun(replied)

      opened(s)
        .change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherRun, purpose: "import" }))
        .expect(alert)
        .toHaveText(`${OTHER_NAME}の返信を取り込めませんでした: runs[0].automationDetails.guid: 別の実行の結果ファイルです`)
        .expect(text("直しました。"))
        .toBeAbsent()
        .expect(title)
        .toHaveText("src")
      expect(s.subscriptions).toStrictEqual([])
    })
  )
})

describe("Viewerで取り込めない返信と、取り込む物の無い結果ファイル", () => {
  it.effect("同じidで中身の違う返信があれば取り込まず、新しい返信が無ければそう知らせて、持ち帰る物を増やさない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const conflicting = replyTo(CHOSEN_TEXT, "00000201-0000-4000-8000-000000000000", "comment", "sato", "直していません。")

      opened(s, replied)
        .change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: conflicting, purpose: "import" }))
        .expect(alert)
        .toHaveText(/^other\.reviewdesk\.sarifの返信を取り込めませんでした: .*同じidで中身の違う返信があります/u)
        .expect(text("直していません。"))
        .toBeAbsent()
        .change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: CHOSEN_TEXT, purpose: "import" }))
        .expect(headerStatus)
        .toHaveText(`${OTHER_NAME}に、取り込む新しい返信はありませんでした。`)
        .expect(alert)
        .toBeAbsent()
      expect(s.subscriptions).toStrictEqual([])
    })
  )
})

describe("Viewerで結果ファイルの文を文として出す", () => {
  it.effect("指摘の文と返信に書かれたHTMLを要素にせず、文のまま出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const markup = '<img src=x onerror="alert(1)"><script>alert(2)</script>'

      const hostile = replyTo(
        CHOSEN_TEXT.replace("変数名tmp2は役割が読み取れない。", "&lt;b&gt;"),
        "00000204-0000-4000-8000-000000000000",
        "comment",
        "<i>x</i>",
        markup
      )

      opened(s, hostile)
        .expect(text(markup))
        .toExist()
        .expect(text("&lt;b&gt;"))
        .toExist()
        .expect(Locator.tag("img"))
        .toBeAbsent()
        .expect(Locator.tag("script"))
        .toBeAbsent()
        .expect(Locator.tag("i"))
        .toBeAbsent()
        .expect(Locator.attr("href", /^(?!#finding-)/u))
        .toBeAbsent()
    })
  )
})

describe("Viewerでレビュー結果をダウンロードする", () => {
  it.effect(
    "貼り付けたレビュー結果は実行のIDの名前でダウンロードし、ダウンロードの後に返信すると、また持ち帰っていない返信として扱う",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(Viewer, { language: "ja" })

        s.type(pasteBox, CHOSEN_TEXT)
          .click(show)
          .resolve(HtmlCommand.Focus, focused)
          .type(nameBox, "suzuki")
          .click(button("完了としてクローズ"))
          .resolve(
            StampReply,
            ViewerMessage.Stamped({
              id: "00000202-0000-4000-8000-000000000000",
              guid: FIRST_FINDING,
              action: "complete",
              time: REPLY_TIME
            })
          )
        expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])

        s.click(downloadButton)
          .expectExact(
            DownloadResult.make({
              text: replyTo(CHOSEN_TEXT, "00000202-0000-4000-8000-000000000000", "complete", "suzuki", ""),
              name: DEFAULT_NAME
            })
          )
          .resolve(DownloadResult, Component.noop)
        expect(s.subscriptions).toStrictEqual([])

        s.click(button("再オープン")).resolve(
          StampReply,
          ViewerMessage.Stamped({ id: "00000203-0000-4000-8000-000000000000", guid: FIRST_FINDING, action: "reopen", time: REPLY_TIME })
        )
        expect(s.subscriptions).toStrictEqual([LEAVE_GUARD])
      })
  )

  it.effect("開く前の確かめの間に返信を取り込めなかった時は、古い確かめを閉じて理由だけを出し、書きかけの返信を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      opened(s)
        .type(replyBox, "書きかけ")
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(button("消して開く"))
        .toExist()
        .change(importFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: ofOtherRun(replied), purpose: "import" }))
        .expect(button("消して開く"))
        .toBeAbsent()
        .expect(alert)
        .toHaveText(`${OTHER_NAME}の返信を取り込めませんでした: runs[0].automationDetails.guid: 別の実行の結果ファイルです`)
        .expect(replyBox)
        .toHaveValue("書きかけ")
    })
  )
})
