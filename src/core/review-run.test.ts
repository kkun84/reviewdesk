import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { findingGuid, RUN_GUID } from "../layers/test/runs.ts"
import { reviewRun, runProblemMessage } from "./review-run.ts"

describe("reviewRun", () => {
  it("観点のある実行の、観点の無い指摘を拒む", () => {
    const run = reviewRun({
      kind: "paths",
      targets: [],
      files: [],
      guid: RUN_GUID,
      tool: { name: "reviewdesk", version: "0.1.0" },
      startTime: "2026-12-13T07:35:03.000Z",
      endTime: "2026-12-13T07:40:00.000Z",
      successful: true,
      rules: [{ id: "naming" }],
      artifacts: [{ side: undefined, path: "a.c", contents: "int a;\n" }],
      findings: [{ guid: findingGuid(0), level: "note", message: "m", artifactIndex: 0, region: { startLine: 1 }, replies: [] }]
    })

    expect(Result.mapError(run, (problems) => problems.map((problem) => runProblemMessage(problem)))).toStrictEqual(
      Result.fail(["観点のある実行ですが、指摘にruleIdがありません"])
    )
  })
})
