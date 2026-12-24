import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { USE_CASES } from "../src/core/use-cases.ts"
import { CLI_USE_CASES } from "../src/layers/node/cli.ts"
import { FailureOutput, NESTED_KEYS, SUCCESS_KEYS, SUCCESS_OUTPUTS } from "../src/layers/node/cli-contract.ts"
import { SCENARIOS } from "../src/layers/node/cli-scenarios.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const SKILLS = ["skills/reviewdesk-record/SKILL.md", "skills/reviewdesk-respond/SKILL.md"]

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const HEADER = /^`([a-z-]+)`の出力は.*次の値を持つ。$/u

const BULLET = /^( *)- ((?:`[^`]+`(?:、)?)+):/u

interface Documented {
  readonly keys: ReadonlyArray<string>
  readonly nested: Readonly<Record<string, ReadonlyArray<string>>>
}

const plain = (key: string): string => key.replace(/\[\]$/u, "")

const keysOfBullet = (group: string): ReadonlyArray<string> => [...group.matchAll(/`([^`]+)`/gu)].map((match) => plain(match[1] ?? ""))

const bulletsAfter = (lines: ReadonlyArray<string>, at: number): ReadonlyArray<RegExpExecArray> => {
  const bullets: Array<RegExpExecArray> = []

  for (const line of lines.slice(at + 1)) {
    const matched = BULLET.exec(line)

    if (matched === null && (line !== "" || bullets.length > 0)) break

    if (matched !== null) bullets.push(matched)
  }

  return bullets
}

const documentedOutput = (bullets: ReadonlyArray<RegExpExecArray>): Documented => {
  const keys: Array<string> = []
  const nested: Record<string, Array<string>> = {}

  for (const [, indent, group] of bullets) {
    const found = keysOfBullet(group ?? "")

    if (indent === "") {
      keys.push(...found)
    } else {
      const owner = keys.at(-1) ?? ""
      nested[owner] = [...(nested[owner] ?? []), ...found]
    }
  }

  return { keys, nested }
}

const documentedOutputs = (text: string): ReadonlyArray<readonly [string, Documented]> => {
  const lines = text.split("\n")

  return lines.flatMap((line, at) => {
    const command = HEADER.exec(line)?.[1]

    return command === undefined ? [] : [[command, documentedOutput(bulletsAfter(lines, at))] as const]
  })
}

const documented = new Map(SKILLS.flatMap((path) => documentedOutputs(read(path))))

const sorted = (values: ReadonlyArray<string>): ReadonlyArray<string> => values.toSorted((left, right) => left.localeCompare(right))

const withoutOk = (keys: ReadonlyArray<string>): ReadonlyArray<string> => keys.filter((key) => key !== "ok")

const TOP_LEVEL = Object.entries(SUCCESS_KEYS).flatMap(([command, keys]) => {
  const written = documented.get(command)

  return written === undefined ? [] : [[command, sorted(written.keys), sorted(withoutOk(keys))] as const]
})

const NESTED = Object.entries(NESTED_KEYS).flatMap(([command, nested]) =>
  Object.entries(nested).map(
    ([key, keys]) => [command, plain(key), sorted(documented.get(command)?.nested[plain(key)] ?? []), sorted(keys)] as const
  )
)

const forSkill = Object.entries(CLI_USE_CASES).flatMap(([command, id]) =>
  USE_CASES[id].surfaces.some((surface) => surface === "skill") ? [command] : []
)

const EXIT_SENTENCE = /成功が(\d)、.+?が(\d)、引数の誤りが(\d)である/u

const writtenExitCodes = (path: string): ReadonlyArray<number> => (EXIT_SENTENCE.exec(read(path)) ?? []).slice(1).map(Number)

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
  it("reviewdesk-respondが名指しする項目と値は、どれも実際の出力かサブコマンドにある", () => {
    const prose = read("skills/reviewdesk-respond/SKILL.md").replaceAll(/^```.*?^```$/gmsu, "")
    const named = [...prose.matchAll(/`([a-z][A-Za-z_]*)`/gu)].map(([, word = ""]) => word)

    expect(
      [...new Set(named)].filter((word) => !VOCABULARY.has(word)),
      "スキルに書いた項目か値の名前が、出力に無いと、エージェントは条件に当てはまる指摘を見落とします"
    ).toStrictEqual([])
  })

  it("スキルから使うユースケースのサブコマンドは、どれも出力の項目を書いている", () => {
    expect(sorted(forSkill.filter((command) => !documented.has(command)))).toStrictEqual([])
  })

  it("出力の項目を書いたサブコマンドは、書き出しスクリプトにある", () => {
    expect(sorted([...documented.keys()].filter((command) => !Object.hasOwn(CLI_USE_CASES, command)))).toStrictEqual([])
  })

  it.each(TOP_LEVEL)("%sの出力の項目は、実際の出力と過不足なく同じ", (_command, written, actual) => {
    expect(written).toStrictEqual(actual)
  })

  it.each(NESTED)("%sの出力の%sの項目は、実際の出力と過不足なく同じ", (_command, _key, written, actual) => {
    expect(written).toStrictEqual(actual)
  })

  it.each(SKILLS.map((path) => [path, writtenExitCodes(path)] as const))(
    "%sは、終了コードの意味を、実際の終了コードの0と1と2で書いている",
    (_path, codes) => {
      expect(codes).toStrictEqual([...new Set(SCENARIOS.map(({ exitCode }) => exitCode))].toSorted((left, right) => left - right))
    }
  )

  it.each(SKILLS)("%sは、失敗した時のerrorの項目を書いている", (path) => {
    expect(read(path)).toMatch(/`ok`が`false`なら.*`error`/u)
  })
})
