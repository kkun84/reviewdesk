import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { findingGuid, toRun } from "../../test/runs.ts"
import { CopyTarget, CopyText, ExpireCopyNotice, MeasureEditor, StampReply, ViewerMessage, type Measure } from "./kit.ts"
import { button, focused, pasteBox, show, text } from "./locators.ts"
import { Viewer } from "./viewer.ts"

const finding = (
  file: number,
  startLine: number,
  replies: ReadonlyArray<{ readonly agent: boolean; readonly text: string; readonly state: "completed" | undefined }> = []
) => ({
  criterion: 0,
  file,
  level: "warning" as const,
  message: `${startLine}行目の指摘。`,
  startLine,
  lines: 0,
  startColumn: undefined,
  width: undefined,
  replies
})

const pathsSarif = renderSarif(
  toRun({
    kind: "paths",
    successful: true,
    criteria: ["naming"],
    files: ["src/a.c", "src/b.c"],
    findings: [finding(0, 3), finding(0, 9, [{ agent: true, text: "直した。", state: "completed" }]), finding(1, 5)]
  })
)

const guid = findingGuid(0)

const time = "2026-12-13T01:00:00.000Z"

const editorTab = (name: string) =>
  HtmlLocator.role("tab", { name: new RegExp(`^${name.replace(".", "\\.")} \\(レビュー2026-12-11 17:13\\)$`, "u") })

const treeItem = (name: string) => HtmlLocator.role("treeitem", { name: new RegExp(`^${name}`, "u") })

const thread = (line: number) => HtmlLocator.role("article", { name: new RegExp(`^${line} 行のコメント スレッド`, "u") })

const glyph = (line: number) => button(`${line} 行目のコメント スレッド`)

const title = (line: number) => Locator.inside(thread(line), HtmlLocator.role("heading", { level: 3 }))

const head = (line: number) => Locator.inside(thread(line), Locator.className("head"))

const sash = (line: number, side: string) => Locator.inside(thread(line), Locator.className(`vs-sash-${side}`))

const item = (name: string) => HtmlLocator.role("menuitem", { name })

const pointer = (x: number, y: number) => ({
  button: 0,
  x,
  y,
  shift: false,
  ctrl: false,
  alt: false,
  meta: false,
  pointerId: 1,
  pointerType: "mouse"
})

const box = { width: 376, natural: 376, height: 150, head: 31, fixed: 110, comments: 300 }

const wide: Measure = {
  width: 1000,
  height: 600,
  contentLeft: 60,
  scrollTop: 0,
  scrollHeight: 600,
  lineHeight: 19,
  charWidth: 7.7,
  rows: [],
  boxes: { [guid]: box },
  ranges: { [guid]: [{ left: 60, top: 38, width: 100, height: 19 }], [findingGuid(1)]: [{ left: 60, top: 152, width: 100, height: 19 }] }
}

const narrow: Measure = { ...wide, width: 400 }

const loaded = (s: HtmlScene.Steps<typeof Viewer>, sarif = pathsSarif) =>
  s.type(pasteBox, sarif).click(show).resolve(HtmlCommand.Focus, focused)

const measured = (s: HtmlScene.Steps<typeof Viewer>, measure: Measure = wide) => loaded(s).mounted(MeasureEditor, measure)

describe("VS Codeの表示でファイルを開く", () => {
  it.effect(
    "履歴のツリーに実行とファイルを並べ、最初のファイルをプレビューのタブで開き、クリックしたファイルでプレビューを置き換える",
    () =>
      Effect.gen(function* () {
        const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

        measured(s)
          .expect(treeItem("2026-12-11 17:13"))
          .toHaveAttributes({ "aria-level": "1", "aria-expanded": "true" })
          .expect(treeItem("a.c"))
          .toHaveAttributes({ "aria-level": "3", "aria-selected": "true" })
          .expect(editorTab("a.c"))
          .toHaveAttributes({ "aria-selected": "true", "aria-description": "プレビュー、読み取り専用" })
          .expect(HtmlLocator.role("navigation", { name: "階層リンク" }))
          .toHaveText("filessrca.c")
          .click(treeItem("b.c"))
          .resolve(HtmlCommand.Focus, focused)
          .mounted(MeasureEditor, wide)
          .expect(editorTab("a.c"))
          .toBeAbsent()
          .expect(editorTab("b.c"))
          .toHaveAttribute("aria-selected", "true")
          .fire(treeItem("b.c"), "dblclick", pointer(0, 0))
          .resolve(HtmlCommand.Focus, focused)
          .expect(editorTab("b.c"))
          .toHaveAttribute("aria-description", "読み取り専用")
          .click(treeItem("a.c"))
          .resolve(HtmlCommand.Focus, focused)
          .mounted(MeasureEditor, wide)
          .expect(editorTab("b.c"))
          .toExist()
      })
  )

  it.effect("タブの閉じるボタンでタブを閉じる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .click(button(/^a\.c \(レビュー2026-12-11 17:13\) 閉じる/u))
        .expect(editorTab("a.c"))
        .toBeAbsent()
    })
  )
})

describe("VS Codeの表示でツリーを操作する", () => {
  it.effect("ツリーでEnterを押すとファイルを固定のタブで開いてエディタに移り、左右の矢印でフォルダを畳んで開く", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .keydown(treeItem("b.c"), "Enter")
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, focused)
        .mounted(MeasureEditor, wide)
        .expect(editorTab("b.c"))
        .toHaveAttribute("aria-description", "読み取り専用")
        .expect(HtmlLocator.role("region", { name: /^b\.c \(/u }))
        .toExist()
        .keydown(treeItem("src"), "ArrowLeft")
        .resolve(HtmlCommand.Focus, focused)
        .expect(treeItem("a.c"))
        .toBeAbsent()
        .keydown(treeItem("src"), "ArrowRight")
        .resolve(HtmlCommand.Focus, focused)
        .expect(treeItem("a.c"))
        .toExist()

      expect(s.pending).toStrictEqual([])
    })
  )

  it.effect("差分のレビューは変更前と変更後を左右に並べ、インライン ビューに切り替えられる", () =>
    Effect.gen(function* () {
      const diffSarif = renderSarif(
        toRun({ kind: "diff", successful: true, criteria: ["naming"], files: ["a.c"], statuses: ["modified"], findings: [finding(0, 1)] })
      )

      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const inline = button("インライン ビューの切り替え")

      loaded(s, diffSarif)
        .mounted(MeasureEditor, wide)
        .expect(Locator.className("vs-split"))
        .toExist()
        .expect(inline)
        .toHaveAttribute("aria-pressed", "false")
        .click(inline)
        .expect(Locator.className("vs-split"))
        .toBeAbsent()
        .expect(inline)
        .toHaveAttribute("aria-pressed", "true")
    })
  )
})

describe("VS Codeの表示でコメントを扱う", () => {
  it.effect("オープンの指摘は開き、クローズした指摘は畳む。行の印でコメントを開け閉めし、フォーカスを移す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .expect(thread(3))
        .toExist()
        .expect(thread(9))
        .toBeAbsent()
        .expect(glyph(9))
        .toHaveAttribute("aria-expanded", "false")
        .click(glyph(9))
        .expectExact(HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.inside(thread(9), text("直した。")))
        .toExist()
        .click(Locator.inside(thread(3), button("閉じる")))
        .resolve(HtmlCommand.Focus, focused)
        .expect(thread(3))
        .toBeAbsent()
        .expect(glyph(3))
        .toHaveAttribute("aria-expanded", "false")
    })
  )

  it.effect("返信...で返信欄を開き、Ctrl+Enterで返信し、Escapeで閉じる。名前が無い時の案内で名前の入力欄に移る", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const reply = Locator.inside(thread(3), HtmlLocator.role("textbox"))

      measured(s)
        .click(Locator.inside(thread(3), button("名前を入れる")))
        .resolve(HtmlCommand.Focus, focused)
        .type(HtmlLocator.role("textbox", { name: "あなたの名前" }), "suzuki")
        .click(Locator.inside(thread(3), button("返信...")))
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.inside(thread(3), button("返信")))
        .toBeDisabled()
        .type(reply, "直す。")
        .keydown(reply, "Enter", { ctrl: true })
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "reply", time }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(Locator.inside(thread(3), text("直す。")))
        .toExist()
        .click(Locator.inside(thread(3), button("返信...")))
        .resolve(HtmlCommand.Focus, focused)
        .keydown(reply, "Escape")
        .resolve(HtmlCommand.Focus, focused)
        .expect(reply)
        .toBeAbsent()
    })
  )
})

describe("VS Codeの表示でコメントを動かす", () => {
  it.effect("見出しをドラッグすると上下左右に動き、見出しは見えている範囲から、枠はコードの領域から出ない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .expect(thread(3))
        .toHaveStyle({ left: "184px", top: "0px", width: "376px" })
        .fire(head(3), "pointerdown", pointer(100, 100))
        .expect(thread(3))
        .toHaveAttribute("class", /\bdragging\b/u)
        .fire(head(3), "pointermove", pointer(60, 130))
        .expect(thread(3))
        .toHaveStyle({ left: "144px", top: "30px" })
        .fire(head(3), "pointermove", pointer(-1000, -1000))
        .expect(thread(3))
        .toHaveStyle({ left: "60px", top: "0px" })
        .fire(head(3), "pointermove", pointer(2000, 2000))
        .expect(thread(3))
        .toHaveStyle({ left: "610px", top: "442px" })
        .fire(head(3), "pointerup", pointer(2000, 2000))
        .expect(Locator.className("dragging"))
        .toBeAbsent()
        .fire(head(3), "dblclick", pointer(0, 0))
        .expect(thread(3))
        .toHaveStyle({ left: "184px", top: "0px" })
    })
  )

  it.effect("見出しの矢印キーでも動き、Shiftで大きく動き、Homeで元に戻る", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .expect(title(3))
        .toHaveAttributes({ tabindex: "0", "aria-describedby": "vs-move-hint" })
        .keydown(title(3), "ArrowDown")
        .expect(thread(3))
        .toHaveStyle({ left: "184px", top: "16px" })
        .keydown(title(3), "ArrowLeft", { shift: true })
        .expect(thread(3))
        .toHaveStyle({ left: "120px", top: "16px" })
        .keydown(title(3), "Home")
        .expect(thread(3))
        .toHaveStyle({ left: "184px", top: "0px" })
    })
  )
})

describe("VS Codeの表示でコメントの大きさを変える", () => {
  it.effect("枠の端をつかんで大きさを変え、選んだ大きさは後から開くコメントの大きさになる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s)
        .fire(sash(3, "e"), "pointerdown", pointer(0, 0))
        .fire(sash(3, "e"), "pointermove", pointer(50, 0))
        .fire(sash(3, "e"), "pointerup", pointer(50, 0))
        .expect(thread(3))
        .toHaveStyle({ left: "184px", width: "426px" })
        .fire(sash(3, "w"), "pointerdown", pointer(0, 0))
        .fire(sash(3, "w"), "pointermove", pointer(-24, 0))
        .fire(sash(3, "w"), "pointerup", pointer(-24, 0))
        .expect(thread(3))
        .toHaveStyle({ left: "160px", width: "450px" })
        .fire(sash(3, "s"), "pointerdown", pointer(0, 0))
        .fire(sash(3, "s"), "pointermove", pointer(0, 1000))
        .fire(sash(3, "s"), "pointerup", pointer(0, 1000))
        .expect(thread(3))
        .toHaveStyle({ height: "410px" })
        .click(glyph(9))
        .resolve(HtmlCommand.Focus, focused)
        .mounted(MeasureEditor, { ...wide, boxes: { [guid]: box, [findingGuid(1)]: { ...box, natural: 700 } } })
        .expect(thread(9))
        .toHaveStyle({ width: "450px", height: "410px" })
    })
  )

  it.effect("編集領域が狭い時はコードの下に差し込み、動かせず、下の端で高さだけを変える", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })

      measured(s, narrow)
        .expect(thread(3))
        .toHaveAttribute("class", /\bdocked\b/u)
        .expect(title(3))
        .toHaveAttribute("tabindex", false)
        .expect(sash(3, "e"))
        .toBeAbsent()
        .fire(sash(3, "s"), "pointerdown", pointer(0, 0))
        .fire(sash(3, "s"), "pointermove", pointer(0, 40))
        .fire(sash(3, "s"), "pointerup", pointer(0, 40))
        .expect(thread(3))
        .toHaveStyle({ height: "190px" })
        .fire(head(3), "dblclick", pointer(0, 0))
        .expect(thread(3))
        .toHaveStyle({ maxHeight: "360px" })
    })
  )
})

describe("VS Codeの表示のショートカット", () => {
  it.effect("ボタンに書いたキーで、サイドバーとパネルを出し入れし、Ctrl+F4で今のタブを閉じる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const panel = HtmlLocator.role("region", { name: /^コメント/u })

      measured(s)
        .fireDocument("keydown", { key: "j", ctrl: true })
        .expect(panel)
        .toBeAbsent()
        .fireDocument("keydown", { key: "j", ctrl: true })
        .expect(panel)
        .toExist()
        .fireDocument("keydown", { key: "B", ctrl: true })
        .expect(HtmlLocator.role("tree", { name: "レビュー履歴" }))
        .toBeAbsent()
        .expect(editorTab("a.c"))
        .toExist()
        .fireDocument("keydown", { key: "F4", ctrl: true })
        .expect(editorTab("a.c"))
        .toBeAbsent()
    })
  )
})

describe("VS Codeの表示でパネルとメニューを使う", () => {
  it.effect("コメントのパネルで絞り込み、選んだコメントのファイルを開いてコメントに移る", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const panel = HtmlLocator.role("region", { name: /^コメント/u })
      const row = (shown: RegExp) => Locator.inside(panel, button(shown))

      measured(s)
        .expect(row(/9行目の指摘。/u))
        .toExist()
        .type(HtmlLocator.role("searchbox", { name: "フィルター (例: text, author)" }), "5行目")
        .expect(row(/9行目の指摘。/u))
        .toBeAbsent()
        .click(row(/5行目の指摘。/u))
        .expectExact(HtmlCommand.ScrollIntoView, HtmlCommand.Focus)
        .resolve(HtmlCommand.ScrollIntoView, focused)
        .resolve(HtmlCommand.Focus, focused)
        .mounted(MeasureEditor, wide)
        .expect(editorTab("b.c"))
        .toHaveAttribute("aria-selected", "true")
        .click(button("パネルの切り替え (Ctrl+J)"))
        .expect(panel)
        .toBeAbsent()
        .expect(button("パネルの切り替え (Ctrl+J)"))
        .toHaveAttribute("aria-pressed", "false")
    })
  )

  it.effect("実行の行のメニューは矢印キーで移り、Escapeで閉じて行に戻り、選ぶとコピーする", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "vscode" })
      const menu = HtmlLocator.role("menu", { name: "コンテキスト メニュー" })

      measured(s)
        .fire(treeItem("2026-12-11 17:13"), "contextmenu", pointer(20, 30))
        .resolve(HtmlCommand.Focus, focused)
        .expect(menu)
        .toExist()
        .keydown(item("表をコピー"), "ArrowUp")
        .resolve(HtmlCommand.Focus, focused)
        .keydown(item("表をコピー"), "Escape")
        .resolve(HtmlCommand.Focus, focused)
        .expect(menu)
        .toBeAbsent()
        .fire(treeItem("2026-12-11 17:13"), "contextmenu", pointer(20, 30))
        .resolve(HtmlCommand.Focus, focused)
        .click(item("表をコピー"))
        .expectExact(CopyText, HtmlCommand.Focus)
        .resolve(HtmlCommand.Focus, focused)
        .resolve(CopyText, ViewerMessage.Copied({ target: CopyTarget.Table() }))
        .resolve(ExpireCopyNotice, ViewerMessage.ExpiredCopyNotice())
        .expect(menu)
        .toBeAbsent()
    })
  )
})
