import { findingTable, toTsv } from "../../../core/finding-table.ts"
import { findingViews } from "../../../core/replies.ts"
import { CopyTarget, type Shown } from "./viewer-model.ts"

export const copied = ({ text, run }: Shown, target: typeof CopyTarget.Type): string =>
  CopyTarget.match(target, {
    Result: () => text,
    Table: () => toTsv(findingTable(findingViews(run))),
    Fix: ({ guid }) => run.findings.find((finding) => finding.guid === guid)?.fix?.lines.join("\n") ?? ""
  })
