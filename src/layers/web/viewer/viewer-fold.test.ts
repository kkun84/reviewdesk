import { describe, it } from "@effect/vitest"
import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { Locator } from "effect/ui/testing"
import { renderSarif, type ReviewRun } from "../../../core/review-run.ts"
import { toRun } from "../../test/runs.ts"
import { button, focused, nth } from "./testing/locators.ts"
import { pastedScene } from "./testing/scenes.ts"

const lines = Locator.className("num")

const unfolded = Locator.className("unfolded")

const added = Locator.className("added")

const reviewed = (kind: "paths" | "diff", startLine: number, files: ReadonlyArray<string> = ["a.c"]): ReviewRun =>
  toRun({
    kind,
    successful: true,
    criteria: ["naming"],
    files,
    statuses: files.map(() => "modified"),
    findings: files.map((_, file) => ({
      criterion: 0,
      file,
      level: "warning",
      message: "指摘。",
      startLine,
      lines: 0,
      startColumn: undefined,
      width: undefined
    }))
  })

describe("Viewerで指摘の無い部分を畳む", () => {
  it.effect("指摘の前後3行を残して畳み、ボタンを押すと開き、もう一度押すと畳む", () =>
    Effect.gen(function* () {
      const s = yield* pastedScene(renderSarif(reviewed("paths", 20)))

      s.expect(lines)
        .toHaveCount(7)
        .expect(nth(lines, 0))
        .toHaveText("17")
        .expect(nth(lines, 6))
        .toHaveText("23")
        .expect(button("非表示188行"))
        .toHaveAttribute("aria-expanded", "false")
        .click(button("非表示16行"))
        .resolve(HtmlCommand.Focus, focused)
        .expect(button("非表示16行"))
        .toBeAbsent()
        .expect(button("折りたたみ"))
        .toHaveAttribute("aria-expanded", "true")
        .expect(unfolded)
        .toHaveCount(16)
        .expect(lines)
        .toHaveCount(23)
        .expect(nth(lines, 1))
        .toHaveText("2")
        .click(button("折りたたみ"))
        .resolve(HtmlCommand.Focus, focused)
        .expect(unfolded)
        .toHaveCount(0)
        .expect(lines)
        .toHaveCount(7)
    })
  )

  it.effect("1つのファイルで開いても、別のファイルの同じ行は畳まれたまま", () =>
    Effect.gen(function* () {
      const s = yield* pastedScene(renderSarif(reviewed("paths", 20, ["a.c", "b.c"])))

      s.click(button("非表示16行"))
        .resolve(HtmlCommand.Focus, focused)
        .expect(lines)
        .toHaveCount(23)
        .click(button(/^b\.c/u))
        .expect(lines)
        .toHaveCount(7)
        .click(button(/^a\.c/u))
        .expect(lines)
        .toHaveCount(23)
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
        .expect(button("非表示92行"))
        .toExist()
        .expect(button("非表示108行"))
        .toExist()
    })
  )
})
