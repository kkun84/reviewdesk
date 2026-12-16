import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import { lineSpan, stateOf, type DiffPair, type Finding as RunFinding, type ReviewRun } from "../../../core/review-run.ts"
import { pairView, type PlacedFinding } from "../../../core/run-view.ts"
import { diffRows, type DiffRow } from "./diff-rows.ts"
import { endingOn, flaggedLines, lineNumber, linesOf, placedOf } from "./file-code.ts"
import { lineSegments } from "./text-marks.ts"
import { FindingThread } from "./refs.ts"
import type { Texts } from "./texts.ts"

export type Discuss<M> = (finding: RunFinding) => View.Content<M>

export const findingId = (guid: string): string => `finding-${guid}`

export const linesLabel = (texts: Texts, finding: RunFinding): string => {
  const span = lineSpan(finding.region)

  return texts.lines(span.startLine, span.endLine)
}

const Finding = <M>(h: Html.H<M>, texts: Texts, placed: PlacedFinding, discuss: Discuss<M>) => {
  const { finding } = placed
  const state = stateOf(finding)

  return h.article
    .key(finding.guid)
    .ref(FindingThread.at(finding.guid))
    .attrs({ id: findingId(finding.guid), tabindex: "-1" })
    .class(`finding level-${finding.level}`, state !== "open" && "closed")
    .children(
      h.header
        .class("finding-head")
        .children(
          h.h3.children(h.span.class("level").children(texts.level[finding.level]), " ", placed.criterion),
          " ",
          h.span.class("where").children(linesLabel(texts, finding)),
          " ",
          h.span.class(`state state-${state}`).children(texts.state[state])
        ),
      h.p
        .class("message")
        .children(placed.outOfRange ? `${texts.outOfRange(finding.region.startLine)}\n\n${finding.message}` : finding.message),
      discuss(finding)
    )
}

const FindingRow = <M>(
  h: Html.H<M>,
  texts: Texts,
  placed: ReadonlyArray<PlacedFinding>,
  discuss: Discuss<M>,
  key: string,
  columns: number
) =>
  placed.length === 0
    ? null
    : h.tr
        .key(`${key}-findings`)
        .class("finding-row")
        .children(
          h.td
            .attr("colspan", String(columns))
            .children(h.div.class("findings").children(placed.map((item) => Finding(h, texts, item, discuss))))
        )

export const marked = <M>(h: Html.H<M>, text: string, line: number | null, placed: ReadonlyArray<PlacedFinding>) =>
  (line === null
    ? [{ text, marked: false }]
    : lineSegments(
        text,
        line,
        placed.flatMap((item) => (item.outOfRange ? [] : [item.range]))
      )
  ).map((segment) => (segment.marked ? h.mark(segment.text) : segment.text))

const Code = <M>(h: Html.H<M>, text: string, line: number | null, placed: ReadonlyArray<PlacedFinding>) =>
  h.td.class("code").children(marked(h, text, line, placed))

const OutOfRange = <M>(h: Html.H<M>, texts: Texts, placed: ReadonlyArray<PlacedFinding>, discuss: Discuss<M>) => {
  const outside = placed.filter((item) => item.outOfRange)

  return outside.length === 0
    ? null
    : h.div.class("findings out-of-range").children(outside.map((item) => Finding(h, texts, item, discuss)))
}

export const ColumnHeads = <M>(h: Html.H<M>, names: ReadonlyArray<string>) =>
  h.thead(h.tr(names.map((name) => h.th.key(name).attr("scope", "col").children(h.span.class("sr").children(name)))))

interface Table<M, C extends View.Children<M>> {
  readonly placed: ReadonlyArray<PlacedFinding>
  readonly discuss: Discuss<M>
  readonly columns: ReadonlyArray<string>
  readonly rows: C
}

const CodeTable = <M, C extends View.Children<M>>(h: Html.H<M>, texts: Texts, table: Table<M, C>) =>
  h.div
    .class("code-view")
    .children(
      OutOfRange(h, texts, table.placed, table.discuss),
      h.table.class("lines").attr("aria-label", texts.code).children(ColumnHeads(h, table.columns), h.tbody.children(table.rows))
    )

export const FileCode = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, artifact: number, discuss: Discuss<M>) => {
  const placed = placedOf(run, artifact)
  const flagged = flaggedLines(placed)

  return CodeTable(h, texts, {
    placed,
    discuss,
    columns: [texts.column.line, texts.column.code],
    rows: linesOf(run, artifact).flatMap((text, line) => [
      h.tr
        .key(`line-${line}`)
        .class(flagged.has(line) && "flagged")
        .children(h.td.class("num").children(lineNumber(line)), Code(h, text, line, placed)),
      FindingRow(h, texts, endingOn(placed, line), discuss, `line-${line}`, 2)
    ])
  })
}

const DiffLine = <M>(h: Html.H<M>, row: DiffRow, at: number, placed: ReadonlyArray<PlacedFinding>, flagged: boolean) =>
  h.tr
    .key(`row-${at}`)
    .class(row.kind, flagged && "flagged")
    .children(
      h.td.class("num").children(lineNumber(row.before)),
      h.td.class("num").children(lineNumber(row.after)),
      h.td.class("sign").children({ context: " ", added: "+", removed: "-" }[row.kind]),
      Code(h, row.text, row.after, placed)
    )

export const PairCode = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, pair: DiffPair, discuss: Discuss<M>) => {
  const view = pairView(run, pair)
  const placed = placedOf(run, view.after.artifact)
  const flagged = flaggedLines(placed)

  return CodeTable(h, texts, {
    placed,
    discuss,
    columns: [texts.column.before, texts.column.after, texts.column.change, texts.column.code],
    rows: diffRows(linesOf(run, view.before.artifact), linesOf(run, view.after.artifact)).flatMap((row, at) => [
      DiffLine(h, row, at, placed, row.after !== null && flagged.has(row.after)),
      row.after === null ? null : FindingRow(h, texts, endingOn(placed, row.after), discuss, `row-${at}`, 4)
    ])
  })
}
