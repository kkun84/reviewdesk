import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { PlacedFinding } from "../../../core/run-view.ts"
import type { CodeRow, FileLayout } from "./code-layout.ts"
import type { Segment } from "./text-marks.ts"
import type { Texts } from "./texts.ts"

const SIGNS = { context: " ", added: "+", removed: "-" } as const

const lineNumber = <M>(h: Html.H<M>, line: number | null) => h.td.class("num").children(line === null ? "" : String(line + 1))

const rowKey = (row: CodeRow): string => `row-${row.before}-${row.after}`

const Line = <M>(h: Html.H<M>, row: CodeRow, marks: ReadonlyArray<Segment> | undefined) =>
  h.tr
    .key(rowKey(row))
    .class(row.kind !== "plain" && row.kind, marks !== undefined && "flagged")
    .children(
      row.kind !== "plain" && lineNumber(h, row.before),
      lineNumber(h, row.after),
      row.kind !== "plain" && h.td.class("sign").children(SIGNS[row.kind]),
      h.td
        .class("code")
        .children(marks === undefined ? row.text : marks.map((segment) => (segment.marked ? h.mark(segment.text) : segment.text)))
    )

export const CodeTable = <M>(h: Html.H<M>, texts: Texts, layout: FileLayout, finding: (placed: PlacedFinding) => View.Content<M>) => {
  const columns =
    layout.comparison === "shown"
      ? [texts.column.before, texts.column.after, texts.column.change, texts.column.code]
      : [texts.column.line, texts.column.code]

  return h.div.class("code-view").children(
    h.table
      .class("lines")
      .attr("aria-label", texts.code)
      .children(
        h.thead(h.tr(columns.map((name) => h.th.key(name).attr("scope", "col").children(h.span.class("sr").children(name))))),
        h.tbody.children(
          layout.rows.flatMap((row) => {
            const flagged = row.after === null ? undefined : layout.flagged.get(row.after)
            const line = h.lazy(Line, row, flagged?.segments)

            return flagged === undefined || flagged.ending.length === 0
              ? [line]
              : [
                  line,
                  h.tr
                    .key(`${rowKey(row)}-findings`)
                    .class("finding-row")
                    .children(
                      h.td.attr("colspan", String(columns.length)).children(h.div.class("findings").children(flagged.ending.map(finding)))
                    )
                ]
          })
        )
      )
  )
}
