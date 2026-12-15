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
