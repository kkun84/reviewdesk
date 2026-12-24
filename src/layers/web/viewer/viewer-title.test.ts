import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import type { HtmlHead } from "effect/ui/html"
import { HtmlLocator, HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { sampleSarif } from "../../test/runs.ts"
import { Viewer } from "./viewer.ts"

describe("Viewerのページの題", () => {
  it.effect.each([
    ["ja", "Reviewdeskの結果", "レビュー結果を貼り付ける", "表示する"],
    ["en", "Reviewdesk results", "Paste Review Result", "Show"]
  ] as const)(
    "文言が%sの時、ページの題は、読み込むまではツールの名前、読み込んだ後はレビューの対象にする",
    ([language, tool, pasteLabel, showLabel]) =>
      Effect.gen(function* () {
        const play = yield* HtmlPlay.make(Viewer, { language })

        const paste = (text: string) =>
          Effect.andThen(
            play.type(HtmlLocator.role("textbox", { name: pasteLabel }), text),
            play.click(HtmlLocator.role("button", { name: showLabel }))
          )

        const title = () => play.root.head<HtmlHead.HtmlHead>().title

        expect(title()).toBe(tool)
        yield* paste("{}")
        expect(title()).toBe(tool)
        yield* paste(sampleSarif)
        expect(title()).toBe("src - Reviewdesk")
      }).pipe(Effect.scoped, Effect.provide(TestHost.layer()))
  )
})
