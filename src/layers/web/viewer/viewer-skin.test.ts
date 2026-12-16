import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { Component } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { sampleSarif } from "../../test/runs.ts"
import { focused, pasteBox, show } from "./locators.ts"
import { StoreSkin } from "./skin.ts"
import { Viewer } from "./viewer.ts"
import { MeasureEditor } from "./vscode/measure.ts"

const skin = (name: string) => HtmlLocator.role("radio", { name })

describe("Viewerの表示を選ぶ", () => {
  it.effect("表示の選択肢は3つで、選ぶと覚えさせ、選んだ選択肢にフォーカスを戻す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.expect(HtmlLocator.role("group", { name: "表示" }))
        .toExist()
        .expect(HtmlLocator.role("radio"))
        .toHaveCount(3)
        .expect(skin("標準"))
        .toBeChecked()
        .click(skin("GitHub"))
        .expectExact(StoreSkin.make({ skin: "github" }), HtmlCommand.Focus)
        .resolve(StoreSkin, Component.noop)
        .resolve(HtmlCommand.Focus, focused)
        .expect(skin("GitHub"))
        .toBeChecked()
        .expect(skin("標準"))
        .toBeChecked(false)

      expect(s.pending).toStrictEqual([])
    })
  )

  it.effect("読み込んだ後も表示を切り替えられ、どの表示でも同じレビュー結果と名前を使う", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const name = HtmlLocator.role("textbox", { name: "あなたの名前" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .mounted(MeasureEditor, {
          width: 400,
          height: 600,
          contentLeft: 60,
          scrollTop: 0,
          scrollHeight: 600,
          lineHeight: 19,
          charWidth: 7.7,
          rows: [],
          boxes: {},
          ranges: {}
        })
        .expect(HtmlLocator.role("tree", { name: "レビュー履歴" }))
        .toExist()
        .click(HtmlLocator.role("button", { name: "設定を開く" }))
        .resolve(HtmlCommand.Focus, focused)
        .type(HtmlLocator.role("textbox", { name: /Author Name/u }), "suzuki")
        .click(skin("GitHub"))
        .resolve(StoreSkin, Component.noop)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("tablist", { name: "レビューの表示" }))
        .toExist()
        .expect(name)
        .toHaveValue("suzuki")
        .click(skin("標準"))
        .resolve(StoreSkin, Component.noop)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
    })
  )
})
