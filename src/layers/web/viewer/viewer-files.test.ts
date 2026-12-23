import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { Component } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { CHOSEN_NAME, CHOSEN_TEXT, DEFAULT_NAME, OTHER_NAME, otherSarif, pickedFile } from "../../test/viewer-files.ts"
import { FileProblem, MAX_FILE_BYTES } from "./file-io.ts"
import {
  alert,
  button,
  chooseFile,
  downloadButton,
  dropArea,
  focused,
  headerStatus,
  importFile,
  openAnotherFile,
  pasteBox,
  replyBox,
  text,
  title
} from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { DownloadResult, ReadResultFile, ViewerMessage } from "./viewer-model.ts"

const question = text(`ダウンロードもコピーもしていない返信と、書きかけの返信は消えます。${OTHER_NAME}を開きますか?`)

const opened = (s: HtmlScene.Steps<typeof Viewer>, shown: string = CHOSEN_TEXT) =>
  s
    .change(chooseFile, { files: [pickedFile] })
    .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: CHOSEN_NAME, text: shown, purpose: "open" }))
    .resolve(HtmlCommand.Focus, focused)

describe("Viewerで結果ファイルを開く", () => {
  it.effect("選んだ結果ファイルを読み込んで表示し、ダウンロードでは元のファイル名を使う", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.change(chooseFile, { files: [pickedFile] })
        .expectExact(ReadResultFile.make({ file: pickedFile, purpose: "open" }))
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: CHOSEN_NAME, text: CHOSEN_TEXT, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(title)
        .toHaveText("src")
        .click(downloadButton)
        .expectExact(DownloadResult.make({ text: CHOSEN_TEXT, name: CHOSEN_NAME }))
        .resolve(DownloadResult, Component.noop)
        .expect(headerStatus)
        .toHaveText(`${CHOSEN_NAME}のダウンロードを開始しました。`)
    })
  )

  it.effect("開始画面の中身の外の余白にドロップした結果ファイルも、ブラウザに開かせずに読み込む", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.drop(dropArea, { files: [pickedFile] })
      expect(s.defaultPrevented).toBe(true)
      s.expectExact(ReadResultFile.make({ file: pickedFile, purpose: "open" }))
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: CHOSEN_NAME, text: CHOSEN_TEXT, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(title)
        .toHaveText("src")
    })
  )

  it.effect("ファイルを選ばずに閉じた時は、表示も書きかけの返信も変えない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, "貼りかけ").change(chooseFile, { files: [] }).expectNone().expect(pasteBox).toHaveValue("貼りかけ")
      opened(s)
        .type(replyBox, "書きかけ")
        .change(openAnotherFile, { files: [] })
        .expectNone()
        .change(importFile, { files: [] })
        .expectNone()
        .expect(title)
        .toHaveText("src")
        .expect(replyBox)
        .toHaveValue("書きかけ")
        .expect(alert)
        .toBeAbsent()
    })
  )

  it.effect("2つ以上のファイルのドロップと、上限より大きいファイルは、読み込まずに理由を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const large = new File([new Uint8Array(MAX_FILE_BYTES + 1)], "large.reviewdesk.sarif")

      s.drop(HtmlLocator.role("main"), { files: [pickedFile, pickedFile] })
        .expectNone()
        .expect(alert)
        .toHaveText("2個のファイルが渡されました。結果ファイルは1つずつ開いてください。")
        .change(chooseFile, { files: [large] })
        .expectNone()
        .expect(alert)
        .toHaveText("large.reviewdesk.sarifは大きすぎるので読み込みません。32MiBまでのファイルを開けます。")
    })
  )
})

describe("Viewerで開けないファイルから今の表示を守る", () => {
  it.effect("UTF-8でないファイルと、Reviewdeskの結果でないファイルは、理由を出し、表示と書きかけの返信を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      opened(s)
        .type(replyBox, "書きかけ")
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.FailedReadFile({ problem: FileProblem.NotUtf8({ name: "a.sarif" }), purpose: "open" }))
        .expect(alert)
        .toHaveText("a.sarifはUTF-8のテキストとして読み込めません。")
        .change(openAnotherFile, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: "b.json", text: "{}", purpose: "open" }))
        .expect(alert)
        .toHaveText(/^b\.jsonはReviewdeskの結果として読み込めません: ./u)
        .expect(title)
        .toHaveText("src")
        .expect(replyBox)
        .toHaveValue("書きかけ")
    })
  )

  it.effect("未保存の返信がある時は、ドロップしたファイルを開く前に確認し、続けるか消して開くかを選べる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      opened(s)
        .type(replyBox, "書きかけ")
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(question)
        .toExist()
        .click(button("このまま続ける"))
        .resolve(HtmlCommand.Focus, focused)
        .expect(replyBox)
        .toHaveValue("書きかけ")
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .click(button("消して開く"))
        .resolve(HtmlCommand.Focus, focused)
        .expect(title)
        .toHaveText("lib/util.c, src")
        .click(downloadButton)
        .expectExact(DownloadResult.make({ text: otherSarif, name: OTHER_NAME }))
        .resolve(DownloadResult, Component.noop)
    })
  )

  it.effect("確認を表示している間に読めないファイルを渡した時は、古い確認を消して理由だけを出し、返信を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      opened(s)
        .type(replyBox, "書きかけ")
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: OTHER_NAME, text: otherSarif, purpose: "open" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(question)
        .toExist()
        .drop(title, { files: [pickedFile] })
        .resolve(ReadResultFile, ViewerMessage.FailedReadFile({ problem: FileProblem.NotUtf8({ name: "a.sarif" }), purpose: "open" }))
        .expect(question)
        .toBeAbsent()
        .expect(button("消して開く"))
        .toBeAbsent()
        .expect(alert)
        .toHaveText("a.sarifはUTF-8のテキストとして読み込めません。")
        .expect(replyBox)
        .toHaveValue("書きかけ")
    })
  )
})

describe("Viewerでダウンロードする結果ファイルの名前", () => {
  it.effect(
    "Reviewdeskの結果の名前でないファイルを開いた時は、名前を.reviewdesk.sarifで終わる名前に整え、結果の名前ならそのままダウンロードする",
    () =>
      Effect.gen(function* () {
        const cases = [
          ["run1.sarif", "run1.reviewdesk.sarif"],
          ["run1.JSON", "run1.reviewdesk.sarif"],
          ["run1.reviewdesk.JSON", "run1.reviewdesk.sarif"],
          ["run1.reviewdesk.json", "run1.reviewdesk.json"],
          ["run1.txt", "run1.txt.reviewdesk.sarif"],
          [".sarif", DEFAULT_NAME],
          [CHOSEN_NAME, CHOSEN_NAME]
        ] as const

        for (const [chosen, downloaded] of cases) {
          const s = yield* HtmlScene.make(Viewer, { language: "ja" })

          s.change(chooseFile, { files: [pickedFile] })
            .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: chosen, text: CHOSEN_TEXT, purpose: "open" }))
            .resolve(HtmlCommand.Focus, focused)
            .click(downloadButton)
            .expectExact(DownloadResult.make({ text: CHOSEN_TEXT, name: downloaded }))
            .resolve(DownloadResult, Component.noop)
        }
      })
  )
})
