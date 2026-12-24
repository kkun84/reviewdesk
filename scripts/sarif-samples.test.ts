import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Result, Schema } from "effect"
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { parseRunLog } from "../src/core/replies.ts"
import { renderSarif } from "../src/core/review-run.ts"
import { rawRun, toRun } from "../src/layers/test/runs.ts"

const SAMPLES = resolve(import.meta.dirname, "../src/core/samples")

const samples = readdirSync(SAMPLES).map((name) => [name, readFileSync(resolve(SAMPLES, name), "utf8")] as const)

const decodeJson = Schema.decodeSync(Schema.fromJsonString(Schema.Json))

const isJsonArray = Schema.is(Schema.Array(Schema.Json))

const isJsonObject = Schema.is(Schema.JsonObject)

const CHOICE = /\.(?:level|kind|state|status|roles\[\])$/u

const entriesOf = function* (value: Schema.Json, path: string): Generator<string> {
  yield CHOICE.test(path) ? `${path}: ${JSON.stringify(value)}` : path

  if (isJsonArray(value)) for (const item of value) yield* entriesOf(item, `${path}[]`)
  else if (isJsonObject(value)) for (const [key, item] of Object.entries(value)) yield* entriesOf(item, `${path}.${key}`)
}

const entriesIn = (sarif: string): ReadonlyArray<string> => [...entriesOf(decodeJson(sarif), "$")]

describe("結果ファイルの標本", () => {
  it.each(samples)("%sを読んで書き直すと、書き手の字下げにした標本と1バイトも変わらない", (_name, text) => {
    expect(
      renderSarif(Result.getOrThrow(parseRunLog(text)).run),
      "結果ファイルの形が標本と違います。形を変えるつもりなら標本も同じ形に直し、保存済みの結果ファイルが今までどおり読めるかを確かめてください"
    ).toBe(`${JSON.stringify(decodeJson(text), undefined, 2)}\n`)
  })

  it("書き手が書く項目と選択肢の値は、全て標本のどれかに出る", () => {
    const shown = new Set(samples.flatMap(([, text]) => entriesIn(text)))
    const written = new Set(fc.sample(rawRun, { numRuns: 200, seed: 1 }).flatMap((raw) => entriesIn(renderSarif(toRun(raw)))))

    expect(
      [...written].filter((entry) => !shown.has(entry)),
      "標本に出ない項目か値を書いています。標本だけを見て形が全て分かるように、src/core/samplesの標本に足してください"
    ).toStrictEqual([])
  })
})
