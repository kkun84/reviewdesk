import { localTimeLabel } from "./local-time.ts"
import type { FindingView } from "./replies.ts"
import { replyState, type FindingState } from "./finding-response.ts"

const HEADER = ["ファイル", "行", "観点", "重大度", "指摘の文", "状態", "理由", "対応した人", "日時"]

const STATE_LABELS: Readonly<Record<FindingState, string>> = {
  open: "オープン",
  completed: "クローズ(完了)",
  not_planned: "クローズ(予定なし)"
}

const BOM = String.fromCodePoint(0xfe_ff)

const FORMULA_START = /^[=+\-@\t\r]/u

const handledBy = (view: FindingView): ReadonlyArray<string> => {
  const change = view.state === "open" ? undefined : view.replies.findLast((reply) => replyState(reply) !== undefined)

  return change === undefined ? ["", ""] : [change.author.name, localTimeLabel(new Date(change.time))]
}

const row = (view: FindingView): ReadonlyArray<string> => [
  view.file,
  String(view.startLine),
  view.criterion,
  view.level,
  view.message,
  STATE_LABELS[view.state],
  view.reason ?? "",
  ...handledBy(view)
]

export const findingTable = (views: ReadonlyArray<FindingView>): ReadonlyArray<ReadonlyArray<string>> => [
  HEADER,
  ...views.map((view) => row(view))
]

const asText = (value: string): string => (FORMULA_START.test(value) ? `'${value}` : value)

const quoted = (value: string): string => `"${value.replaceAll('"', '""')}"`

const csvCell = (value: string): string => quoted(asText(value))

export const toCsv = (rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  `${BOM}${rows.map((cells) => cells.map((cell) => csvCell(cell)).join(",")).join("\r\n")}\r\n`

const NEEDS_QUOTES = /[\t\n\r"]/u

const tsvCell = (value: string): string => {
  const text = asText(value)

  return NEEDS_QUOTES.test(text) ? quoted(text) : text
}

export const toTsv = (rows: ReadonlyArray<ReadonlyArray<string>>): string =>
  `${rows.map((cells) => cells.map((cell) => tsvCell(cell)).join("\t")).join("\r\n")}\r\n`
