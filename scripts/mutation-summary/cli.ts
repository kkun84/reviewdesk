import { readFile } from "node:fs/promises"
import { parseArgs } from "node:util"
import { decodeReport, formatSummary, parseRunLog } from "./summary.ts"

const { values } = parseArgs({
  options: { report: { type: "string" }, "run-log": { type: "string" }, "blob-base": { type: "string" } }
})

const report = decodeReport(await readFile(values.report ?? ".mutator/report/mutation.json", "utf8"))

const runLog = values["run-log"]

process.stdout.write(
  formatSummary(report, {
    ...(values["blob-base"] === undefined ? {} : { blobBase: values["blob-base"] }),
    ...(runLog === undefined ? {} : { run: parseRunLog(await readFile(runLog, "utf8")) })
  })
)
