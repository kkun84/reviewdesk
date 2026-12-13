import type { View } from "effect/ui"
import type { Html } from "effect/ui/html"
import type { DiffPair, Finding as RunFinding, ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, pairView, placeFindings, type PlacedFinding } from "../../../core/run-view.ts"
import { splitLines } from "../../../core/text.ts"
import { diffRows, type DiffRow } from "./diff-rows.ts"
import { lineSegments } from "./text-marks.ts"
import type { Texts } from "./texts.ts"

const linesOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<string> =>
  artifact === null ? [] : splitLines(artifactContents(run, artifact))

const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

const endingOn = (placed: ReadonlyArray<PlacedFinding>, line: number): ReadonlyArray<PlacedFinding> =>
  placed.filter((item) => !item.outOfRange && item.range.endLine === line)

const lineNumber = (line: number | null): string => (line === null ? "" : String(line + 1))

export type Discuss<M> = (finding: RunFinding) => View.Content<M>

const Finding = <M>(h: Html.H<M>, texts: Texts, placed: PlacedFinding, discuss: Discuss<M>) =>
  h.article
    .class(`finding level-${placed.finding.level}`)
    .children(
      h.header
        .class("finding-head")
        .children(h.span.class("level").children(texts.level[placed.finding.level]), h.span.class("criterion").children(placed.criterion)),
      h.p
        .class("message")
        .children(
          placed.outOfRange ? `${texts.outOfRange(placed.finding.region.startLine)}\n\n${placed.finding.message}` : placed.finding.message
        ),
      discuss(placed.finding)
    )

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

const Code = <M>(h: Html.H<M>, text: string, line: number | null, placed: ReadonlyArray<PlacedFinding>) =>
  h.td.class("code").children(
    (line === null
      ? [{ text, marked: false }]
      : lineSegments(
          text,
          line,
          placed.flatMap((item) => (item.outOfRange ? [] : [item.range]))
        )
    ).map((segment) => (segment.marked ? h.mark(segment.text) : segment.text))
  )

const OutOfRange = <M>(h: Html.H<M>, texts: Texts, placed: ReadonlyArray<PlacedFinding>, discuss: Discuss<M>) => {
  const outside = placed.filter((item) => item.outOfRange)

  return outside.length === 0 ? null : h.div.class("out-of-range").children(outside.map((item) => Finding(h, texts, item, discuss)))
}

export const FileCode = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, artifact: number, discuss: Discuss<M>) => {
  const placed = placedOf(run, artifact)

  return h.div
    .class("code-view")
    .children(
      OutOfRange(h, texts, placed, discuss),
      h.table
        .class("lines")
        .children(
          h.tbody(
            linesOf(run, artifact).flatMap((text, line) => [
              h.tr.key(`line-${line}`).children(h.td.class("num").children(lineNumber(line)), Code(h, text, line, placed)),
              FindingRow(h, texts, endingOn(placed, line), discuss, `line-${line}`, 2)
            ])
          )
        )
    )
}

const DiffLine = <M>(h: Html.H<M>, row: DiffRow, at: number, placed: ReadonlyArray<PlacedFinding>) =>
  h.tr
    .key(`row-${at}`)
    .class(row.kind)
    .children(
      h.td.class("num").children(lineNumber(row.before)),
      h.td.class("num").children(lineNumber(row.after)),
      h.td.class("sign").children({ context: " ", added: "+", removed: "-" }[row.kind]),
      Code(h, row.text, row.after, placed)
    )

export const PairCode = <M>(h: Html.H<M>, texts: Texts, run: ReviewRun, pair: DiffPair, discuss: Discuss<M>) => {
  const view = pairView(run, pair)
  const placed = placedOf(run, view.after.artifact)

  return h.div
    .class("code-view")
    .children(
      OutOfRange(h, texts, placed, discuss),
      h.table
        .class("lines diff")
        .children(
          h.tbody(
            diffRows(linesOf(run, view.before.artifact), linesOf(run, view.after.artifact)).flatMap((row, at) => [
              DiffLine(h, row, at, placed),
              row.after === null ? null : FindingRow(h, texts, endingOn(placed, row.after), discuss, `row-${at}`, 4)
            ])
          )
        )
    )
}
