import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"

export const button = (name: string | RegExp): Locator.Locator => HtmlLocator.role("button", { name })

export const pasteBox = HtmlLocator.role("textbox", { name: "レビュー結果を貼り付ける" })

export const show = button("表示する")

export const nameBox = HtmlLocator.role("textbox", { name: "あなたの名前" })

export const replyBox = HtmlLocator.role("textbox", { name: "返信" })

export const text = (shown: string): Locator.Locator => Locator.text(shown)

export const focused = { found: true }

export const nth = (locator: Locator.Locator, at: number): Locator.Locator =>
  Locator.make(`${locator.description} [${at}]`, (root) => locator.all(root).slice(at, at + 1))

export const chooseFile = HtmlLocator.label("結果ファイルを選んで開く")

export const importFile = HtmlLocator.label("別の結果ファイルから返信を取り込む")

export const title = HtmlLocator.role("heading", { level: 1 })

export const main = HtmlLocator.role("main")

export const alert = HtmlLocator.role("alert")

export const downloadButton = button("レビュー結果をダウンロード")

export const headerStatus = Locator.inside(HtmlLocator.role("banner"), nth(HtmlLocator.role("status"), 0))

export const openAnotherFile = HtmlLocator.label("別のレビュー結果を開く")

export const dropArea = Locator.className("drop-area")
