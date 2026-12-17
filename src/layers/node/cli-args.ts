import { parseArgs, type ParseArgsOptionsConfig } from "node:util"
import { DEFAULT_HISTORY_FOLDER } from "../../services/settings.ts"

export const CLI_OPTIONS = {
  diff: { type: "boolean", default: false },
  criteria: { type: "string" },
  history: { type: "string", default: DEFAULT_HISTORY_FOLDER },
  partial: { type: "boolean", default: false },
  server: { type: "string" },
  "review-request": { type: "string" },
  finding: { type: "string" },
  author: { type: "string" },
  agent: { type: "boolean", default: false },
  state: { type: "string" },
  message: { type: "string" },
  output: { type: "string" }
} as const satisfies ParseArgsOptionsConfig

export const parse = (args: ReadonlyArray<string>) => parseArgs({ args: [...args], allowPositionals: true, options: CLI_OPTIONS })

export type Parsed = ReturnType<typeof parse>
