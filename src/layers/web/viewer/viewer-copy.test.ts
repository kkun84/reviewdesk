import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { sampleSarif, toRun } from "../../test/runs.ts"
import { focused, pasteBox, show } from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { CopyTarget, CopyText, ExpireCopyNotice, ViewerMessage } from "./kit.ts"

const headerStatus = Locator.inside(HtmlLocator.role("banner"), HtmlLocator.role("status"))

describe("Viewerから結果を持ち出す", () => {
  it.effect("コピーできた時は知らせて少し後に消し、できなかった時はレビュー結果を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })
      const copy = HtmlLocator.role("button", { name: "レビュー結果をコピー" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(headerStatus)
        .toHaveText("")
        .click(copy)
        .expectExact(CopyText.make({ text: sampleSarif, target: CopyTarget.Result() }))
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result() }))
        .expect(headerStatus)
        .toHaveText("コピーしました。")
        .expectExact(ExpireCopyNotice.make())
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
        .expect(headerStatus)
        .toHaveText("")
        .click(copy)
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Result() }))
        .expect(HtmlLocator.role("textbox", { name: "レビュー結果の中身" }))
        .toHaveValue(sampleSarif)
    })
  )

  it.effect("コピーできなかった後に前の知らせの期限が来ても、選んでコピーできる欄を消さない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })
      const copy = HtmlLocator.role("button", { name: "レビュー結果をコピー" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .click(copy)
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result() }))
        .click(copy)
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Result() }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
        .expect(HtmlLocator.role("textbox", { name: "レビュー結果の中身" }))
        .toExist()
    })
  )
})

describe("Viewerで修正案を見る", () => {
  const fixRun = toRun({
    kind: "paths",
    successful: true,
    criteria: ["naming"],
    files: ["a.c"],
    findings: [
      {
        criterion: 0,
        file: 0,
        level: "warning",
        message: "名前が曖昧。",
        startLine: 2,
        lines: 0,
        startColumn: undefined,
        width: undefined,
        fix: { description: "名前をcountにする", lines: 2 }
      }
    ]
  })

  const fixSarif = renderSarif(fixRun)
  const target = CopyTarget.Fix({ guid: fixRun.findings[0]?.guid ?? "" })
  const copyFix = HtmlLocator.role("button", { name: "修正案の行をコピー" })

  it.effect("指摘の下に修正案の説明と、レビュー時点の行を置き換える差分を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, fixSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("修正案: 名前をcountにする"))
        .toExist()
        .expect(Locator.text("-line 2"))
        .toExist()
        .expect(Locator.text("+  return count {0};"))
        .toExist()
    })
  )

  it.effect("修正案の行をコピーでき、できなかった時は修正案の行を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })
      const fixStatus = Locator.inside(HtmlLocator.role("region", { name: "修正案" }), HtmlLocator.role("status"))

      s.type(pasteBox, fixSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .click(copyFix)
        .expectExact(CopyText.make({ text: "  return count {0};", target }))
        .resolve(CopyText, ViewerMessage.Copied({ target }))
        .expect(fixStatus)
        .toHaveText("コピーしました。")
        .expect(headerStatus)
        .toHaveText("")
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
        .expect(fixStatus)
        .toHaveText("")
        .click(copyFix)
        .resolve(CopyText, ViewerMessage.FailedCopy({ target }))
        .expect(HtmlLocator.role("textbox", { name: "修正案の行" }))
        .toHaveValue("  return count {0};")
    })
  )
})
