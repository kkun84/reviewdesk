import { describe, expect, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { Locator } from "effect/ui/testing"
import { renderSarif } from "../../../core/review-run.ts"
import { findingGuid, toRun } from "../../test/runs.ts"
import { button, focused, nameBox, nth, pasteBox, show, text } from "./locators.ts"
import { StampReply, ViewerMessage } from "./kit.ts"
import { Viewer } from "./viewer.ts"

const time = "2026-12-13T01:00:00.000Z"

const finding = (file: number, startLine: number) => ({
  criterion: 0,
  file,
  level: "warning" as const,
  message: `${startLine}行目の指摘。`,
  startLine,
  lines: 0,
  startColumn: undefined,
  width: undefined
})

const diffSarif = renderSarif(
  toRun({
    kind: "diff",
    successful: true,
    criteria: ["naming"],
    files: ["src/a.c", "src/lib/b.c"],
    statuses: ["modified", "added"],
    findings: [finding(0, 60), finding(1, 2)]
  })
)

const loaded = (s: HtmlScene.Steps<typeof Viewer>) => s.type(pasteBox, diffSarif).click(show).resolve(HtmlCommand.Focus, focused)

const inA = (shown: string) => Locator.inside(HtmlLocator.role("region", { name: "src/a.c" }), text(shown))

const treeItem = (name: string) => HtmlLocator.role("treeitem", { name: new RegExp(`^${name}`, "u") })

const tab = (name: string) => HtmlLocator.role("tab", { name: new RegExp(`^${name}`, "u") })

describe("GitHubの表示で変更されたファイルを見る", () => {
  it.effect("変更されたファイルのタブで、ファイルごとに差分と指摘を並べ、確認済みにしたファイルを畳んで数える", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })
      const viewed = HtmlLocator.role("checkbox", { name: "確認済み" })

      loaded(s)
        .expect(tab("変更されたファイル"))
        .toHaveAttribute("aria-selected", "true")
        .expect(HtmlLocator.role("heading", { level: 2, name: "src/a.c" }))
        .toExist()
        .expect(HtmlLocator.role("heading", { level: 2, name: "src/lib/b.c" }))
        .toExist()
        .expect(HtmlLocator.role("article", { name: "60行目へのコメント" }))
        .toExist()
        .expect(text("0 / 2 ファイルを確認済み"))
        .toExist()
        .click(Locator.inside(HtmlLocator.role("region", { name: "src/a.c" }), viewed))
        .expect(text("1 / 2 ファイルを確認済み"))
        .toExist()
        .expect(button("src/a.cの差分"))
        .toHaveAttribute("aria-expanded", "false")
        .expect(HtmlLocator.role("article", { name: "60行目へのコメント" }))
        .toBeAbsent()
        .click(button("src/a.cの差分"))
        .expect(HtmlLocator.role("article", { name: "60行目へのコメント" }))
        .toExist()
    })
  )

  it.effect("変更と指摘の前後3行だけを出し、隠した行を上や下に広げられる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })

      loaded(s)
        .expect(text("@@ -1,4 +1,4 @@"))
        .toExist()
        .expect(inA("line 57"))
        .toExist()
        .expect(inA("line 56"))
        .toBeAbsent()
        .click(nth(button("上に広げる"), 0))
        .expect(inA("line 56"))
        .toExist()
        .expect(inA("line 37"))
        .toExist()
        .expect(inA("line 36"))
        .toBeAbsent()
        .click(nth(button("下に広げる"), 0))
        .expect(inA("line 5"))
        .toExist()
    })
  )
})

describe("GitHubの表示で移動する", () => {
  it.effect("ファイルツリーは矢印キーで移り、Enterで差分の見出しへ移る。絞り込むと合うファイルだけを出す", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })

      loaded(s)
        .expect(treeItem("src"))
        .toHaveAttributes({ "aria-expanded": "true", "aria-level": "1" })
        .keydown(treeItem("a.c"), "ArrowDown")
        .resolve(HtmlCommand.Focus, focused)
        .keydown(treeItem("lib"), "ArrowLeft")
        .resolve(HtmlCommand.Focus, focused)
        .expect(treeItem("b.c"))
        .toBeAbsent()
        .expect(treeItem("lib"))
        .toHaveAttribute("tabindex", "0")
        .keydown(treeItem("a.c"), "Enter")
        .expectExact(HtmlCommand.ScrollIntoView, HtmlCommand.Focus)
        .resolve(HtmlCommand.ScrollIntoView, focused)
        .resolve(HtmlCommand.Focus, focused)
        .expect(treeItem("a.c"))
        .toHaveAttribute("aria-selected", "true")
        .type(HtmlLocator.role("searchbox", { name: "変更されたファイルを絞り込む" }), "b.c")
        .expect(treeItem("a.c"))
        .toBeAbsent()
        .type(HtmlLocator.role("searchbox", { name: "変更されたファイルを絞り込む" }), "zzz")
        .expect(text("絞り込みに合うファイルはありません。"))
        .toExist()

      expect(s.pending).toStrictEqual([])
    })
  )

  it.effect("タブは左右の矢印キーで切り替え、会話のタブに指摘の会話を、チェックのタブに観点を並べる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })

      loaded(s)
        .keydown(tab("変更されたファイル"), "ArrowRight")
        .resolve(HtmlCommand.Focus, focused)
        .expect(tab("会話"))
        .toHaveAttribute("aria-selected", "true")
        .expect(HtmlLocator.role("tabpanel"))
        .toHaveAttribute("aria-labelledby", "gh-tab-conversation")
        .expect(HtmlLocator.role("heading", { name: "指摘の会話(2件)" }))
        .toExist()
        .click(button("src/a.c"))
        .resolve(HtmlCommand.ScrollIntoView, focused)
        .resolve(HtmlCommand.Focus, focused)
        .expect(tab("変更されたファイル"))
        .toHaveAttribute("aria-selected", "true")
        .keydown(tab("変更されたファイル"), "ArrowLeft")
        .resolve(HtmlCommand.Focus, focused)
        .expect(HtmlLocator.role("img", { name: "完了" }))
        .toExist()
    })
  )
})

describe("GitHubの表示で指摘に対応する", () => {
  const guid = findingGuid(0)

  it.effect("返信を書いてコメントし、会話を解決すると畳み、開き直して解決を取り消せる", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })
      const thread = HtmlLocator.role("article", { name: "60行目へのコメント" })
      const inThread = (locator: Parameters<typeof Locator.inside>[1]) => Locator.inside(thread, locator)

      loaded(s)
        .expect(inThread(button("会話を解決")))
        .toBeDisabled()
        .type(nameBox, "suzuki")
        .click(inThread(button("返信を書く…")))
        .resolve(HtmlCommand.Focus, focused)
        .expect(inThread(button("コメント")))
        .toBeDisabled()
        .type(inThread(HtmlLocator.role("textbox", { name: "返信" })), "直した。")
        .click(inThread(button("コメント")))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "reply", time }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(inThread(text("直した。")))
        .toExist()
        .click(inThread(button("会話を解決")))
        .resolve(StampReply, ViewerMessage.Stamped({ guid, action: "completed", time }))
        .resolve(HtmlCommand.Focus, focused)
        .expect(button("suzukiがこの会話を解決済みにしました。"))
        .toHaveAttribute("aria-expanded", "false")
        .expect(inThread(text("直した。")))
        .toBeAbsent()
        .click(button("suzukiがこの会話を解決済みにしました。"))
        .expect(inThread(button("会話の解決を取り消す")))
        .toBeDisabled(false)
    })
  )

  it.effect("返信欄はキャンセルかEscapeで閉じ、返信を書くボタンに戻る。予定なしとしてクローズは理由を書くまで押せない", () =>
    Effect.gen(function* () {
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "github" })
      const thread = HtmlLocator.role("article", { name: "60行目へのコメント" })
      const inThread = (locator: Parameters<typeof Locator.inside>[1]) => Locator.inside(thread, locator)
      const reply = inThread(HtmlLocator.role("textbox", { name: "返信" }))

      loaded(s)
        .type(nameBox, "suzuki")
        .expect(inThread(button("予定なしとしてクローズ")))
        .toBeDisabled()
        .click(inThread(button("返信を書く…")))
        .resolve(HtmlCommand.Focus, focused)
        .type(reply, "仕様どおり。")
        .expect(inThread(button("予定なしとしてクローズ")))
        .toBeDisabled(false)
        .keydown(reply, "Escape")
        .resolve(HtmlCommand.Focus, focused)
        .expect(reply)
        .toBeAbsent()
        .click(inThread(button("返信を書く…")))
        .resolve(HtmlCommand.Focus, focused)
        .expect(reply)
        .toHaveValue("仕様どおり。")
        .click(inThread(button("キャンセル")))
        .resolve(HtmlCommand.Focus, focused)
        .expect(inThread(button("返信を書く…")))
        .toExist()
    })
  )
})
