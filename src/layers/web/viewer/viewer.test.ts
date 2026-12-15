import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { subjectLabel } from "../../../core/run-view.ts"
import { sampleRun, toRun } from "../../test/runs.ts"
import { Viewer } from "./viewer.ts"
import { CopyTarget, CopyText, ViewerMessage } from "./viewer-model.ts"

const sarif = renderSarif(sampleRun)
const pasteBox = HtmlLocator.role("textbox", { name: "レビュー結果を貼り付ける" })
const show = HtmlLocator.role("button", { name: "表示する" })

describe("Viewerで結果を読み込む", () => {
  it.effect("貼り付けたレビュー結果の概要と最初のファイルの指摘を見せ、別のレビュー結果を貼り付ける画面に戻れる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, sarif)
        .click(show)
        .expect(HtmlLocator.role("heading", { name: subjectLabel(sampleRun) }))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
        .expect(Locator.text("変数名tmp2は役割が読み取れない。"))
        .toExist()
        .expect(Locator.text("(記録された位置がこのファイルの外です: 420行目)"))
        .toExist()
        .click(HtmlLocator.role("button", { name: "別のレビュー結果を貼り付ける" }))
        .expect(pasteBox)
        .toHaveValue("")
    })
  )

  it.effect("swarm-reviewの結果でない貼り付けは、理由を出して貼り付けた中身を残す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, "{}").click(show).expect(HtmlLocator.role("alert")).toExist().expect(pasteBox).toHaveValue("{}")
    })
  )
})

describe("Viewerで差分のレビューを見る", () => {
  it.effect("変更前と変更後の行を並べ、変更後の行の指摘の範囲に印を付ける", () =>
    Effect.gen(function* () {
      const diffSarif = renderSarif(
        toRun({
          kind: "diff",
          successful: true,
          criteria: ["naming"],
          files: ["a.c"],
          statuses: ["modified"],
          findings: [{ criterion: 0, file: 0, level: "error", message: "名前が曖昧。", startLine: 1, lines: 0, startColumn: 4, width: 5 }]
        })
      )

      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, diffSarif)
        .click(show)
        .expect(Locator.text("// before/a.c"))
        .toExist()
        .expect(Locator.tag("mark"))
        .toHaveText("after")
        .expect(Locator.text("名前が曖昧。"))
        .toExist()
    })
  )
})

describe("Viewerから結果を持ち出す", () => {
  it.effect("コピーできた時は知らせ、できなかった時はレビュー結果を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })
      const copy = HtmlLocator.role("button", { name: "レビュー結果をコピー" })

      s.type(pasteBox, sarif)
        .click(show)
        .click(copy)
        .expectExact(CopyText.make({ text: sarif, target: CopyTarget.Result() }))
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Result() }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("コピーしました。")
        .click(copy)
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Result() }))
        .expect(HtmlLocator.role("textbox", { name: "レビュー結果の中身" }))
        .toHaveValue(sarif)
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
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, fixSarif)
        .click(show)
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
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, fixSarif)
        .click(show)
        .click(copyFix)
        .expectExact(CopyText.make({ text: "  return count {0};", target }))
        .resolve(CopyText, ViewerMessage.Copied({ target }))
        .expect(HtmlLocator.role("status"))
        .toHaveText("コピーしました。")
        .click(copyFix)
        .resolve(CopyText, ViewerMessage.FailedCopy({ target }))
        .expect(HtmlLocator.role("textbox", { name: "修正案の行" }))
        .toHaveValue("  return count {0};")
    })
  )
})
