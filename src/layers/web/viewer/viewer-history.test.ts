import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { editedReply } from "../../test/viewer-files.ts"
import { button } from "./testing/locators.ts"
import { chosenScene } from "./testing/scenes.ts"

const open = button("編集履歴 ▾")

const close = button("編集履歴 ▴")

const list = Locator.className("versions")

const latestRow = button("2026/12/13 11:00:00")

const firstRow = button("2026/12/13 10:00:00")

const showLatest = button("最新版を表示")

const said = Locator.className("reply-text")

describe("Viewerで返信の編集履歴を見る", () => {
  it.effect("日時を選んでも一覧は開いたままで、「最新版を表示」を押しても一覧の開閉は変わらない", () =>
    Effect.gen(function* () {
      const s = yield* chosenScene(editedReply)

      s.expect(list)
        .toBeAbsent()
        .expect(said)
        .toHaveText("名前をcountに直しました。")
        .expect(open)
        .toHaveAttribute("aria-expanded", "false")

      s.click(open)
        .expect(list)
        .toHaveText("2026/12/13 11:00:002026/12/13 10:00:00")
        .expect(latestRow)
        .toHaveAttribute("aria-current", "true")
        .expect(showLatest)
        .toBeAbsent()

      s.click(firstRow)
        .expect(list)
        .toHaveText("2026/12/13 11:00:002026/12/13 10:00:00")
        .expect(said)
        .toHaveText("直しました。")
        .expect(showLatest)
        .toExist()

      s.click(showLatest)
        .expect(said)
        .toHaveText("名前をcountに直しました。")
        .expect(showLatest)
        .toBeAbsent()
        .expect(close)
        .toHaveAttribute("aria-expanded", "true")
    })
  )

  it.effect("前の文を表示したまま一覧を閉じても、その文が残り、一覧をまた開ける", () =>
    Effect.gen(function* () {
      const s = yield* chosenScene(editedReply)

      s.click(open).click(firstRow).click(close).expect(list).toBeAbsent().expect(said).toHaveText("直しました。")

      s.click(open).expect(firstRow).toHaveAttribute("aria-current", "true").expect(said).toHaveText("直しました。")

      s.click(close).click(showLatest).expect(list).toBeAbsent().expect(said).toHaveText("名前をcountに直しました。")
    })
  )

  it.effect("一覧で最新の日時を選ぶと、最新の文に戻り、「最新版を表示」を出さない", () =>
    Effect.gen(function* () {
      const s = yield* chosenScene(editedReply)

      s.click(open).click(firstRow).click(latestRow).expect(said).toHaveText("名前をcountに直しました。").expect(showLatest).toBeAbsent()
    })
  )
})
