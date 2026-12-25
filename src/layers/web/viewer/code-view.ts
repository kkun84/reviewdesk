import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { PlacedFinding } from "../../../core/run-view.ts"
import type { CodeBlock, CodeRow, FileLayout } from "./code-layout.ts"
import type { Segment } from "./text-marks.ts"
import type { Texts } from "./texts.ts"

const SIGNS = { context: " ", added: "+", removed: "-" } as const

const lineNumber = <M>(h: Html.H<M>, line: number | null, fold?: View.Content<M>) =>
  h.td.class("num").children(fold, line === null ? "" : String(line + 1))

const rowKey = (row: CodeRow): string => `row-${row.before}-${row.after}`

const Line = <M>(h: Html.H<M>, row: CodeRow, marks: ReadonlyArray<Segment> | undefined, unfolded: boolean, fold?: View.Content<M>) =>
  h.tr
    .key(rowKey(row))
    .class(row.kind !== "plain" && row.kind, marks !== undefined && "flagged", unfolded && "unfolded")
    .children(
      row.kind !== "plain" && lineNumber(h, row.before, fold),
      row.kind === "plain" ? lineNumber(h, row.after, fold) : lineNumber(h, row.after),
      row.kind !== "plain" && h.td.class("sign").children(SIGNS[row.kind]),
      h.td
        .class("code")
        .children(marks === undefined ? row.text : marks.map((segment) => (segment.marked ? h.mark(segment.text) : segment.text)))
    )

interface CodeParts<M> {
  readonly finding: (placed: PlacedFinding) => View.Content<M>
  readonly fold: (name: string, lineCount: number) => { readonly opened: boolean; readonly toggle: View.Content<M> }
}

export const CodeTable = <M>(h: Html.H<M>, texts: Texts, layout: FileLayout, { finding, fold }: CodeParts<M>) => {
  const columns =
    layout.comparison === "shown"
      ? [texts.column.before, texts.column.after, texts.column.change, texts.column.code]
      : [texts.column.line, texts.column.code]

  const wide = (key: string, name: string, content: View.Content<M>) =>
    h.tr
      .key(key)
      .class(name)
      .children(h.td.attr("colspan", String(columns.length)).children(content))

  const codeRow = (row: CodeRow) => {
    const flagged = row.after === null ? undefined : layout.flagged.get(row.after)
    const line = h.lazy(Line, row, flagged?.segments, false)

    return flagged === undefined || flagged.ending.length === 0
      ? [line]
      : [line, wide(`${rowKey(row)}-findings`, "finding-row", h.div.class("findings").children(flagged.ending.map(finding)))]
  }

  const block = ({ rows, foldable }: CodeBlock) => {
    const [first] = rows

    if (!foldable || first === undefined) return rows.flatMap((row) => codeRow(row))

    const name = rowKey(first)
    const { opened, toggle } = fold(name, rows.length)

    return opened
      ? rows.map((row) => (row === first ? Line(h, row, undefined, true, toggle) : h.lazy(Line, row, undefined, true)))
      : [wide(`${name}-fold`, "fold-row", toggle)]
  }

  return h.div.class("code-view").children(
    h.table
      .class("lines")
      .attr("aria-label", texts.code)
      .children(
        h.thead(h.tr(columns.map((name) => h.th.key(name).attr("scope", "col").children(h.span.class("sr").children(name))))),
        h.tbody.children(layout.blocks.flatMap((part) => block(part)))
      )
  )
}
