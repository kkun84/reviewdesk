import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlLocator } from "effect/ui/html/testing"
import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { findingViews } from "../../../core/replies.ts"
import { sampleRun, sampleSarif } from "../../test/runs.ts"
import { button } from "./testing/locators.ts"
import { pastedScene } from "./testing/scenes.ts"
import { CopyText } from "./viewer-commands.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

describe("Viewerで表をコピーする", () => {
  it.effect("表をコピーするとExcelに貼れるタブ区切りの一覧を渡し、できなかった時は表を選んでコピーできる欄を出す", () =>
    Effect.gen(function* () {
      const table = toTsv(findingTable(findingViews(sampleRun)))
      const s = yield* pastedScene(sampleSarif)

      s.click(button("表をコピー"))
        .expectExact(CopyText.make({ text: table, target: CopyTarget.Table(), revision: 0 }))
        .resolve(CopyText, ViewerMessage.FailedCopy({ target: CopyTarget.Table() }))
        .expect(HtmlLocator.role("textbox", { name: "表の内容" }))
        .toHaveValue(table)
    })
  )
})
