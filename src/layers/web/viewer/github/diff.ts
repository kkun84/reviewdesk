import { ColumnHeads, marked } from "../code-view.ts"
import type { DiffRow } from "../diff-rows.ts"
import { changedRows, endingOn, flaggedLines, lineNumber, type FileCode } from "../file-code.ts"
import { EXPAND_LINES, hunkItems, type ExpandDirection, type HunkItem } from "../hunks.ts"
import {
  Icon,
  ViewerMessage,
  type H,
  type IconName,
  type Loaded,
  type Message,
  type PlacedFinding,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { gapKey, revealOf } from "./state.ts"
import { GithubThread } from "./thread.ts"

type Gap = Extract<HunkItem, { kind: "gap" }>

const ExpandButton = (h: H, label: string, icon: IconName, message: Message) =>
  h.button.class("gh-expand").attrs({ type: "button", "aria-label": label, title: label }).on("click", message).children(Icon(h, icon))

const expandButtons = (h: H, texts: Texts, file: number, item: Gap) => {
  const key = gapKey(file, item.gap)
  const expand = (direction: ExpandDirection) => ViewerMessage.ExpandedGithubGap({ key, direction, hidden: item.hidden })

  if (item.hidden === 0) return []

  if (item.hidden <= EXPAND_LINES) return [ExpandButton(h, texts.github.expandAll, "unfold", expand("all"))]

  return [
    item.up ? ExpandButton(h, texts.github.expandUp, "foldUp", expand("up")) : null,
    item.down ? ExpandButton(h, texts.github.expandDown, "foldDown", expand("down")) : null
  ]
}

const GapRow = (h: H, texts: Texts, file: number, item: Gap, paired: boolean) =>
  h.tr
    .key(`gap-${item.gap}`)
    .class("gh-hunk")
    .children(
      h.td
        .class("gh-hunk-num")
        .attr("colspan", paired ? "2" : "1")
        .children(expandButtons(h, texts, file, item)),
      h.td
        .class("gh-hunk-code")
        .attr("colspan", paired ? "2" : "1")
        .children(item.header ?? "", item.hidden === 0 ? null : h.span.class("sr").children(` ${texts.github.hidden(item.hidden)}`))
    )

const SIGNS: Readonly<Record<DiffRow["kind"], string>> = { context: " ", added: "+", removed: "-" }

const CodeRow = (h: H, code: FileCode, row: DiffRow, at: number, flagged: ReadonlySet<number>) =>
  h.tr
    .key(`row-${at}`)
    .class(`gh-line gh-${row.kind}`, row.after !== null && flagged.has(row.after) && "flagged")
    .children(
      code.paired ? h.td.class("gh-num").children(lineNumber(row.before)) : null,
      h.td.class("gh-num").children(lineNumber(row.after)),
      code.paired ? h.td.class("gh-sign").children(SIGNS[row.kind]) : null,
      h.td.class("gh-code").children(marked(h, row.text, row.after, code.placed))
    )

export const Threads = (h: H, texts: Texts, run: ReviewRun, placed: ReadonlyArray<PlacedFinding>, loaded: Loaded) =>
  h.div.class("gh-threads").children(placed.map((item) => GithubThread(h, texts, run, item, loaded)))

const ThreadRow = (
  h: H,
  texts: Texts,
  run: ReviewRun,
  placed: ReadonlyArray<PlacedFinding>,
  key: string,
  columns: number,
  loaded: Loaded
) =>
  placed.length === 0
    ? null
    : h.tr
        .key(`${key}-threads`)
        .class("gh-thread-row")
        .children(h.td.attr("colspan", String(columns)).children(Threads(h, texts, run, placed, loaded)))

export const DiffTable = (h: H, texts: Texts, run: ReviewRun, code: FileCode, index: number, loaded: Loaded) => {
  const columns = code.paired ? 4 : 2
  const flagged = flaggedLines(code.placed)

  const names = code.paired
    ? [texts.column.before, texts.column.after, texts.column.change, texts.column.code]
    : [texts.column.line, texts.column.code]

  return h.table
    .class("gh-diff")
    .attr("aria-label", texts.code)
    .children(
      ColumnHeads(h, names),
      h.tbody(
        hunkItems(code.rows, changedRows(code), revealOf(loaded.github, index)).flatMap((item) =>
          item.kind === "gap"
            ? [GapRow(h, texts, index, item, code.paired)]
            : [
                CodeRow(h, code, item.row, item.at, flagged),
                item.row.after === null
                  ? null
                  : ThreadRow(h, texts, run, endingOn(code.placed, item.row.after), `row-${item.at}`, columns, loaded)
              ]
        )
      )
    )
}
