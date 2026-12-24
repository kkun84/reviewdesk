import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { Locator } from "effect/ui/testing"
import { renderSarif, type ReviewRun } from "../../../core/review-run.ts"
import { toRun } from "../../test/runs.ts"
import { button, nth } from "./testing/locators.ts"
import { pastedScene } from "./testing/scenes.ts"

const lines = Locator.className("num")

const added = Locator.className("added")

const reviewed = (kind: "paths" | "diff", startLine: number): ReviewRun =>
  toRun({
    kind,
    successful: true,
    criteria: ["naming"],
    files: ["a.c"],
    statuses: ["modified"],
    findings: [
      {
        criterion: 0,
        file: 0,
        level: "warning",
        message: "指摘。",
        startLine,
        lines: 0,
        startColumn: undefined,
        width: undefined
      }
    ]
  })

describe("Viewerで指摘の無い部分を畳む", () => {
  it.effect("指摘の前後3行を残して畳み、ボタンを押すと開き、もう一度押すと畳む", () =>
    Effect.gen(function* () {
      const s = yield* pastedScene(renderSarif(reviewed("paths", 20)))
      const above = button("指摘のない16行")

      s.expect(lines)
        .toHaveCount(7)
        .expect(nth(lines, 0))
        .toHaveText("17")
        .expect(nth(lines, 6))
        .toHaveText("23")
        .expect(button("指摘のない188行"))
        .toHaveAttribute("aria-expanded", "false")
        .click(above)
        .expect(above)
        .toHaveAttribute("aria-expanded", "true")
        .expect(lines)
        .toHaveCount(23)
        .expect(nth(lines, 0))
        .toHaveText("1")
        .click(above)
        .expect(lines)
        .toHaveCount(7)
    })
  )

  it.effect("差分のレビューでは、指摘の無い変更の行も残し、変更の無い行だけを畳む", () =>
    Effect.gen(function* () {
      const run = reviewed("diff", 1)

      const artifacts = run.artifacts.map(({ side, path, contents }) => ({
        side,
        path,
        contents: side === "after" ? contents.replace("line 100 ", "changed ") : contents
      }))

      const s = yield* pastedScene(renderSarif({ ...run, artifacts }))

      s.expect(added)
        .toHaveCount(2)
        .expect(nth(added, 1))
        .toHaveText(/^100\+changed/u)
        .expect(button("指摘のない92行"))
        .toExist()
        .expect(button("指摘のない108行"))
        .toExist()
    })
  )
})
