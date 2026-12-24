import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const VIEWER = readFileSync(resolve(import.meta.dirname, "../src/entrypoints/web/viewer.html"), "utf8")

const maxPixels = (property: string): number => (/^(?:border|outline|box-shadow)/u.test(property) ? 6 : 2)

const longPixels = (html: string): ReadonlyArray<string> =>
  [...html.matchAll(/(?:([\w-]+):)?[^:;{}]*\dpx[^:;{}]*/gu)].flatMap(([declaration, property = ""]) =>
    [...declaration.matchAll(/[\d.]+(?=px)/gu)].some(([length]) => Number(length) > maxPixels(property)) ? [declaration.trim()] : []
  )

const declarationsOf = (html: string, selector: string): ReadonlyMap<string, string> => {
  const [, block = ""] = html.split(`${selector} {`)

  return new Map([...block.slice(0, block.indexOf("}")).matchAll(/([\w-]+): ([^;]*);/gu)].map(([, name = "", value = ""]) => [name, value]))
}

describe("HTMLのビューアのCSSの長さ", () => {
  it("remで書き、pxは細い線と角丸と、線の幅の分の調整だけに使う", () => {
    expect(
      longPixels(VIEWER),
      "ブラウザの文字の大きさの設定に従うように、remで書きます(16px = 1rem)。pxは、6px以下の線と角丸と、2px以下の調整だけに使います"
    ).toStrictEqual([])
  })

  it.each([
    ["p { color: red; font-size: 14px; }", "font-size: 14px"],
    ["p { padding: 0.5rem 16px }", "padding: 0.5rem 16px"],
    ["p { width: calc(100% - 3px); }", "width: calc(100% - 3px)"],
    ["p { border: 7px solid red; }", "border: 7px solid red"],
    ["@media (min-width: 720px) { p { margin: 0; } }", "min-width: 720px)"],
    ["@media (width > 720px) { p { margin: 0; } }", "@media (width > 720px)"]
  ])("「%s」から「%s」を見つける", (css, found) => {
    expect(longPixels(css)).toStrictEqual([found])
  })
})

describe("HTMLのビューアの返信欄", () => {
  it("大きさを中身から切り離し、返信を1文字入力するたびに、指摘を含む表全体のレイアウトを計算し直さない", () => {
    const replyBox = declarationsOf(VIEWER, ".discussion textarea")

    expect(replyBox.get("contain"), "containが無いと、大きなファイルで返信の入力が遅れます。contain: size layoutを書きます").toBe(
      "size layout"
    )
    expect(replyBox.has("height"), "contain: sizeを付けるとrowsから高さが決まらず、返信欄がつぶれます。heightも書きます").toBe(true)
  })
})
