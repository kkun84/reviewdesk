import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { sampleSarif, toRun } from "../../test/runs.ts"
import { focused, pasteBox, show } from "./locators.ts"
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

const stopped = renderSarif(
  toRun({
    kind: "paths",
    successful: false,
    criteria: ["naming", "perf"],
    files: ["src/app/main.c", "src/app/util.c", "deep/x/y/z.py"],
    findings: [finding(0, "error", 3), finding(0, "warning", 5), finding(1, "note", 2), { ...finding(2, "warning", 7), criterion: 1 }]
  })
)

describe("Viewerでレビューの概要を見る", () => {
  it.effect("対応が要る指摘の数、重大度ごとの数、観点ごとの数を出し、途中で止まったレビューはそのことを知らせる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, stopped)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("このレビューは途中で止まりました。終えていない観点の指摘は入っていません。"))
        .toExist()
        .expect(Locator.text("対応が要る指摘3件"))
        .toExist()
        .expect(Locator.text("4件 / 3ファイル"))
        .toExist()
        .expect(Locator.text("エラー1件、警告2件、情報1件"))
        .toExist()
        .expect(Locator.text("観点(2件)"))
        .toExist()
        .expect(Locator.text("観点 naming 3件 未完了"))
        .toExist()
        .expect(Locator.text("観点 perf 1件"))
        .toExist()
    })
  )

  it.effect("終えたレビューには、止まった知らせを出さない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("このレビューは途中で止まりました。終えていない観点の指摘は入っていません。"))
        .toBeAbsent()
    })
  )

  it.effect("指摘の無いレビューは、ファイルの一覧を出さず、指摘が無いことを伝える", () =>
    Effect.gen(function* () {
      const none = renderSarif(toRun({ kind: "paths", successful: true, criteria: ["naming"], files: ["src/app/main.c"], findings: [] }))
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, none)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("main"))
        .toHaveText("指摘はありません。")
        .expect(HtmlLocator.role("navigation"))
        .toBeAbsent()
        .expect(Locator.text("対応が要る指摘0件"))
        .toBeAbsent()
    })
  )

  it.effect("英語では、件数に合わせて単数と複数を書き分ける", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "en", skin: "swarm" })

      s.type(HtmlLocator.role("textbox", { name: "Paste Review Result" }), sampleSarif)
        .click(HtmlLocator.role("button", { name: "Show" }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("1 finding needs action"))
        .toExist()
        .expect(Locator.text("1 finding in 1 file"))
        .toExist()
        .expect(Locator.text("0 errors, 1 warning, 0 notes"))
        .toExist()
        .expect(Locator.text("Criteria (1)"))
        .toExist()
    })
  )
})

describe("Viewerでファイルの一覧を見る", () => {
  it.effect("ファイルの一覧は、フォルダだけの階層を1行にまとめ、一覧の最初のファイルを開き、対応の要らないファイルに印を付ける", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, stopped)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.text("deep/x/y"))
        .toExist()
        .expect(HtmlLocator.role("heading", { name: "deep/x/y/z.py" }))
        .toExist()
        .expect(HtmlLocator.role("button", { name: /^z\.py/u }))
        .toHaveAttribute("aria-current", "true")
        .expect(HtmlLocator.role("button", { name: /^main\.c/u }))
        .toHaveAttribute("aria-current", false)
        .expect(HtmlLocator.role("button", { name: "util.c 1 対応済み" }))
        .toExist()
        .expect(HtmlLocator.role("button", { name: "main.c 2" }))
        .toExist()
        .click(HtmlLocator.role("button", { name: /^main\.c/u }))
        .expect(HtmlLocator.role("heading", { name: "src/app/main.c" }))
        .toExist()
        .expect(HtmlLocator.role("button", { name: /^main\.c/u }))
        .toHaveAttribute("aria-current", "true")
    })
  )
})
