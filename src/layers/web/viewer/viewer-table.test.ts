import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlLocator, HtmlScene } from "effect/ui/html/testing"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { findingViews } from "../../../core/replies.ts"
import { sampleRun, sampleSarif } from "../../test/runs.ts"
import { button, focused, pasteBox, show } from "./locators.ts"
import { Viewer } from "./viewer.ts"
import { CopyTarget, CopyText, ViewerMessage } from "./kit.ts"

describe("Viewerで表をコピーする", () => {
  it.effect("表をコピーするとExcelに貼れるタブ区切りの一覧を渡し、できなかった時は表を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const table = toTsv(findingTable(findingViews(sampleRun)))
      const s = yield* HtmlScene.make(Viewer, { language: "ja", skin: "swarm" })

      s.type(pasteBox, sampleSarif)
        .click(show)
        .resolve(HtmlCommand.Focus, focused)
        .click(button("表をコピー"))
        .expectExact(CopyText.make({ text: table, target: CopyTarget.Table() }))
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Table() }))
        .expect(HtmlLocator.role("textbox", { name: "表の中身" }))
        .toHaveValue(table)
    })
  )
})
