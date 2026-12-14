import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import { decodeReport, formatSummary } from "./summary.ts"

const { values } = parseArgs({ options: { report: { type: "string" }, "blob-base": { type: "string" } } })

const report = decodeReport(await readFile(values.report ?? ".mutator/report/mutation.json", "utf8"))

process.stdout.write(formatSummary(report, values["blob-base"] === undefined ? {} : { blobBase: values["blob-base"] }))
