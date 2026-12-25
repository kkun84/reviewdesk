import * as fc from "fast-check"
import { FINDING_STATES } from "../src/core/finding-response.ts"
import type { ReviewRun } from "../src/core/review-run.ts"
import { renderSarif } from "../src/core/write-run.ts"
import { sarifInState } from "../src/layers/test/response-matrix.ts"
import { version } from "../package.json" with { type: "json" }
import { contentsOf, rawRun, toRun, withContents, type RawRun } from "../src/layers/test/runs.ts"

export { parseSarif } from "../src/core/parse-run.ts"

export { main } from "../src/layers/node/cli.ts"

export { version }

export { contentsOf }

export const sampledResults = (count: number): ReadonlyArray<string> =>
  fc.sample(rawRun, { seed: 122, numRuns: count }).map((raw) => renderSarif(toRun(raw)))

export const resultsInState = Object.fromEntries(FINDING_STATES.map((state) => [state, sarifInState(state)]))

const FINDING = { criterion: 0, file: 0, level: "warning", message: "{0}", startLine: 2, lines: 1, startColumn: 1, width: 4 } as const

const raw = {
  successful: false,
  criteria: ["naming", "perf.md"],
  files: ["src/app/main.c", "src/lib/a b.ts", "README.md"],
  statuses: ["modified", "renamed", "unchanged"],
  listed: [
    { path: "src/clean.c", status: "deleted" },
    { path: "src/日本語.txt", status: "copied" }
  ],
  findings: [
    {
      ...FINDING,
      fix: { description: "直す", lines: 3 },
      replies: [
        { agent: true, text: "直した。", state: "completed" },
        { agent: false, text: "仕様どおり。", state: "not_planned" }
      ]
    },
    { ...FINDING, file: 1, level: "note" },
    { ...FINDING, file: 2, level: "error" }
  ]
} as const satisfies Omit<RawRun, "kind">

const shortened = (run: ReviewRun): ReviewRun => withContents(run, ({ contents }) => contents.split("\n").slice(0, 4).join("\n"))

export const fullResults = {
  revisions: renderSarif(shortened(toRun({ ...raw, kind: "diff", afterRevision: true }))),
  folders: renderSarif(shortened(toRun({ ...raw, kind: "diff", beforeFolder: true, folder: "after" }))),
  paths: renderSarif(shortened(toRun({ ...raw, kind: "paths" })))
}
