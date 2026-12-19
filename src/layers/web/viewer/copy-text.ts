import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { findingViews } from "../../../core/replies.ts"
import { parseOnce } from "./parse-once.ts"
import { CopyTarget } from "./viewer-model.ts"

const tableOf = (text: string): string => {
  const parsed = parseOnce(text)

  return parsed.ok ? toTsv(findingTable(findingViews(parsed.run))) : ""
}

const fixLinesOf = (text: string, guid: string): string => {
  const parsed = parseOnce(text)
  const fix = parsed.ok ? parsed.run.findings.find((finding) => finding.guid === guid)?.fix : undefined

  return fix === undefined ? "" : fix.lines.join("\n")
}

export const copied = (text: string, target: typeof CopyTarget.Type): string =>
  CopyTarget.match(target, { Result: () => text, Table: () => tableOf(text), Fix: ({ guid }) => fixLinesOf(text, guid) })
