import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { findingGuid, toRun } from "../../test/runs.ts"
import { focused, nth, pasteBox, show } from "./locators.ts"
import { Viewer } from "./viewer.ts"

const finding = (file: number, level: "error" | "warning" | "note", startLine: number, lines = 0) => ({
  criterion: 0,
  file,
  level,
  message: `${startLine}行目の指摘。`,
  startLine,
  lines,
  startColumn: undefined,
  width: undefined
})

describe("Viewerでファイルの指摘を見る", () => {
  const run = toRun({
    kind: "paths",
    successful: true,
    criteria: ["naming"],
    files: ["a.c"],
    findings: [
      { ...finding(0, "warning", 5, 2), replies: [{ agent: false, text: "直した。", state: "completed" }] },
      finding(0, "error", 3)
    ]
  })

  it.effect("指摘には行と状態を添え、ファイルの先頭に、行の順に並べた指摘へのリンクを出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, renderSarif(run))
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("link"))
        .toHaveCount(2)
        .expect(HtmlLocator.role("link", { name: "3行目 エラー" }))
        .toHaveAttribute("href", `#finding-${findingGuid(1)}`)
        .expect(HtmlLocator.role("link", { name: "5〜7行目 警告 クローズ(完了)" }))
        .toHaveAttribute("href", `#finding-${findingGuid(0)}`)
        .expect(nth(HtmlLocator.role("article"), 0))
        .toHaveAttribute("id", `finding-${findingGuid(1)}`)
        .expect(nth(HtmlLocator.role("article"), 0))
        .toHaveText(/^エラー 観点 naming 3行目 オープン3行目の指摘。/u)
        .expect(nth(HtmlLocator.role("article"), 1))
        .toHaveText(/^警告 観点 naming 5〜7行目 クローズ\(完了\)5行目の指摘。/u)
    })
  )

  it.effect("指摘の範囲の行に印を付け、指摘を範囲の最後の行の下に出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, renderSarif(run))
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.className("flagged"))
        .toHaveCount(4)
        .expect(nth(Locator.className("flagged"), 0))
        .toHaveText("3line 3")
        .expect(nth(Locator.className("flagged"), 3))
        .toHaveText("7line 7")
        .expect(nth(Locator.inside(Locator.tag("tbody"), Locator.tag("tr")), 8))
        .toHaveText(/^警告 観点 naming 5〜7行目/u)
        .expect(HtmlLocator.role("columnheader"))
        .toHaveCount(2)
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
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("// before/a.c"))
        .toExist()
        .expect(Locator.tag("mark"))
        .toHaveText("after")
        .expect(Locator.and(Locator.className("added"), Locator.className("flagged")))
        .toHaveText("1+// after/a.c")
        .expect(Locator.className("removed"))
        .toHaveText("1-// before/a.c")
        .expect(HtmlLocator.role("columnheader"))
        .toHaveCount(4)
        .expect(Locator.className("skipped"))
        .toBeAbsent()
        .expect(Locator.text("名前が曖昧。"))
        .toExist()
    })
  )

  it.effect("変更が大きすぎる時は、行ごとの比較を省いたことを知らせ、変更後のコードと指摘だけを見せる", () =>
    Effect.gen(function* () {
      const run = toRun({
        kind: "diff",
        successful: true,
        criteria: ["naming"],
        files: ["a.c"],
        statuses: ["modified"],
        findings: [finding(0, "error", 3)]
      })

      const after = Array.from({ length: 1500 }, (_, at) => `after ${at + 1}`)

      const contents = { before: after.toReversed().join("\n"), after: after.join("\n") }

      const rewritten = {
        ...run,
        artifacts: run.artifacts.map(({ side, path }) => ({ side, path, contents: contents[side ?? "after"] }))
      }

      const s = yield* HtmlScene.make(Viewer, { language: "ja" })

      s.type(pasteBox, renderSarif(rewritten))
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.className("skipped"))
        .toHaveText("変更が大きいため、変更前との行ごとの比較を省き、変更後のコードだけを表示しています。")
        .expect(HtmlLocator.role("columnheader"))
        .toHaveCount(2)
        .expect(Locator.className("num"))
        .toHaveCount(1500)
        .expect(Locator.className("flagged"))
        .toHaveText("3after 3")
        .expect(HtmlLocator.role("article"))
        .toHaveText(/3行目の指摘。/u)
        .expect(HtmlLocator.role("link", { name: "3行目 エラー" }))
        .toHaveAttribute("href", `#finding-${findingGuid(0)}`)
    })
  )
})
