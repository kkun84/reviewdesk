import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { CLI_USE_CASES } from "../src/layers/node/cli.ts"
import { FailureOutput, SUCCESS_OUTPUTS } from "../src/layers/node/testing/cli-contract.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const SKILLS = ["skills/reviewdesk-record/SKILL.md", "skills/swarm-review/SKILL.md", "skills/reviewdesk-respond/SKILL.md"]

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const wordsOf = (output: Schema.Top): ReadonlyArray<string> => {
  const text = JSON.stringify(Schema.toJsonSchemaDocument(output).schema)
  const names = text.matchAll(/"(?!items"|properties")([A-Za-z_]+)":\{/gu)
  const values = Array.from(text.matchAll(/"enum":\[([^\]]*)\]/gu), ([, listed = ""]) => listed).join(",")

  return [...names, ...values.matchAll(/"([^"]*)"/gu)].map(([, word = ""]) => word)
}

const VOCABULARY = new Set([
  ...[...Object.values(SUCCESS_OUTPUTS), FailureOutput].flatMap((output) => wordsOf(output)),
  ...Object.keys(CLI_USE_CASES),
  "true",
  "false"
])

describe("スキルに書いた書き出しスクリプトの出力", () => {
  it.each(SKILLS)("%sが名指しする項目と値は、どれも実際の出力かサブコマンドにある", (path) => {
    const named = [...read(path).matchAll(/`([a-z][A-Za-z_]*)`/gu)].map(([, word = ""]) => word)

    expect(named).not.toStrictEqual([])
    expect(
      [...new Set(named)].filter((word) => !VOCABULARY.has(word)),
      "スキルに書いた項目か値の名前が、出力に無いと、エージェントは条件に当てはまる指摘を見落とします"
    ).toStrictEqual([])
  })
})
