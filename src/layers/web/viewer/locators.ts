import { HtmlLocator } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"

export const button = (name: string | RegExp): Locator.Locator => HtmlLocator.role("button", { name })

export const pasteBox = HtmlLocator.role("textbox", { name: "または、レビュー結果を貼り付ける" })

export const show = button("開く")

export const nameBox = HtmlLocator.role("textbox", { name: "返信者名" })

export const replyBox = HtmlLocator.role("textbox", { name: "返信" })

export const text = (shown: string): Locator.Locator => Locator.text(shown)

export const focused = { found: true }

export const nth = (locator: Locator.Locator, at: number): Locator.Locator =>
  Locator.make(`${locator.description} [${at}]`, (root) => locator.all(root).slice(at, at + 1))

export const chooseFile = HtmlLocator.label("結果ファイルを開く")

export const importFile = HtmlLocator.label("ファイルから返信を取り込む")

export const title = HtmlLocator.role("heading", { level: 1 })

export const alert = HtmlLocator.role("alert")

export const downloadButton = button("レビュー結果をダウンロード")

export const headerStatus = Locator.inside(HtmlLocator.role("banner"), Locator.className("status"))

export const openAnotherFile = HtmlLocator.label("別のレビュー結果を開く")

export const dropArea = Locator.className("drop-area")
