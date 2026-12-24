import { describe, expect, it } from "vitest"
import { languageOf } from "./texts.ts"

describe("Viewerの文言の言語", () => {
  it.each([
    ["ja", "ja"],
    ["ja-JP", "ja"],
    ["JA", "ja"],
    ["en-US", "en"],
    ["", "en"]
  ])("ブラウザの言語が「%s」なら%sにする", (tag, language) => {
    expect(languageOf(tag)).toBe(language)
  })
})
