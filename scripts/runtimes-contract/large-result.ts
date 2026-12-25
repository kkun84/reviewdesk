import { assert } from "vitest"
import { replyText } from "../../src/core/finding-response.ts"
import { parseSarif } from "../../src/core/parse-run.ts"
import { renderSarif } from "../../src/core/write-run.ts"
import { mapFindings, sampleRun } from "../../src/layers/test/runs.ts"

export const RESULT = "r.reviewdesk.sarif"

const [finding] = sampleRun.findings

assert(finding !== undefined)

export const { guid: FINDING } = finding

const LONG = "読み書きに時間のかかる長さの文。".repeat(40_000)

export const LARGE_RESULT = renderSarif(mapFindings(sampleRun, (item) => ({ ...item, message: LONG })))

export const repliesIn = (result: string): ReadonlyArray<string> => {
  const parsed = parseSarif(result)
  assert(parsed.ok)

  return parsed.run.findings.flatMap(({ replies }) => replies.map((reply) => replyText(reply))).toSorted()
}
