import { Result, Schema } from "effect"
import { afterEach, describe, expect, it } from "vitest"
import { CLI_USE_CASES } from "./cli.ts"
import { FailureOutput, SUCCESS_OUTPUTS } from "./cli-contract.ts"
import { inWorkspace, releaseFakes, SCENARIOS, type Scenario } from "./cli-scenarios.ts"

afterEach(releaseFakes)

const EXACT = { onExcessProperty: "error" } as const

const labelOf = ({ command, label }: Scenario): string => `${command}: ${label}`

const succeeded = SCENARIOS.filter(({ exitCode }) => exitCode === 0)

const refused = SCENARIOS.filter(({ exitCode }) => exitCode !== 0)

describe("書き出しスクリプトの全サブコマンドの出力契約", () => {
  it.each(Object.keys(CLI_USE_CASES))("%sは、成功と業務の失敗と引数の誤りの場合を試す", (command) => {
    const exits = SCENARIOS.filter((scenario) => scenario.command === command).map((scenario) => scenario.exitCode)

    expect([...new Set(exits)].toSorted((left, right) => left - right)).toStrictEqual([0, 1, 2])
  })

  it.each(succeeded.map((scenario) => [labelOf(scenario), scenario] as const))(
    "%s: 終了コード0で、決めた項目だけを持つok: trueのJSONを返す",
    async (_label, scenario) => {
      const { exitCode, output } = await inWorkspace(scenario.run)

      expect(exitCode).toBe(0)
      expect(JSON.parse(JSON.stringify(output))).toStrictEqual(output)
      expect(() => Result.getOrThrow(Schema.decodeUnknownResult(SUCCESS_OUTPUTS[scenario.command], EXACT)(output))).not.toThrow()
    }
  )

  it.each(refused.map((scenario) => [labelOf(scenario), scenario] as const))(
    "%s: 失敗は、ok: falseとerrorの文だけのJSONを返す",
    async (_label, scenario) => {
      const { exitCode, output } = await inWorkspace(scenario.run)
      const failure = Result.getOrThrow(Schema.decodeUnknownResult(FailureOutput, EXACT)(output))

      expect(exitCode).toBe(scenario.exitCode)
      expect(failure.error).not.toBe("")
      expect(failure.error.includes("使い方:")).toBe(scenario.exitCode === 2)
    }
  )
})
