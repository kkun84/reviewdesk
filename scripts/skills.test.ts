import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Arbitrary, Effect, JsonSchema, Result, Schema, SchemaRepresentation } from "effect"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import { CHANGES_FILE_KEYS, parseDiffSpec } from "../src/core/diff-spec.ts"
import { FINDINGS_FILE_KEYS, parseFindingsFile } from "../src/core/findings.ts"
import { decodeText } from "../src/core/text.ts"
import { COMMANDS } from "../src/layers/node/cli.ts"
import { CASES } from "./runtimes-contract/cases.ts"

const SKILLS = resolve(import.meta.dirname, "../skills")

const readSkill = (name: string): string => readFileSync(resolve(SKILLS, name, "SKILL.md"), "utf8")

const names = readdirSync(SKILLS)

const FrontMatter = Schema.Struct({ "disable-model-invocation": Schema.optional(Schema.Boolean) })

const frontMatterOf = (name: string): typeof FrontMatter.Type =>
  Schema.decodeUnknownSync(FrontMatter)(parse(/^---\n(.*?)\n---\n/su.exec(readSkill(name))?.[1] ?? ""))

const PRODUCTS = /anthropic|claude|codex|copilot|gemini|gpt|openai|\b(?:cursor|fable|grok|haiku|opus|sonnet)\b|\btask`?ツール/giu

describe("SKILL.md", () => {
  it("サブエージェントを多数動かすスキルと、コードを直すスキルだけを、頼まれた時にだけ使わせる", () => {
    expect(
      names.filter((name) => frontMatterOf(name)["disable-model-invocation"] === true),
      "reviewdesk-respondとswarm-reviewはdisable-model-invocationをtrueにする。reviewdesk-recordに付けると、他のスキルから呼べなくなる"
    ).toStrictEqual(["reviewdesk-respond", "swarm-review"])
  })

  it.each(names)("%sに、特定のモデルやエージェント製品の名前を書かない", (name) => {
    expect(
      readSkill(name).match(PRODUCTS),
      "「サブエージェントを起動する」のように、どのエージェントでも通じる動作で書く。製品ごとの事情は、action.ymlのプロンプトに書く"
    ).toBeNull()
  })
})

describe.each([
  ["reviewdesk-record", "validate"],
  ["reviewdesk-record", "save"],
  ["reviewdesk-respond", "findings"],
  ["reviewdesk-respond", "reply"]
] as const)("%sが使う%s", (name, command) => {
  it("引数を全てSKILL.mdに書く", () => {
    expect(
      COMMANDS[command].options.filter((option) => !readSkill(name).includes(`--${option}`)),
      "エージェントは、SKILL.mdに無い引数を使えない"
    ).toStrictEqual([])
  })
})

interface Format {
  readonly parse: (text: string) => Result.Result<unknown, ReadonlyArray<string>>
  readonly keys: Readonly<Record<string, ReadonlyArray<string>>>
  readonly beyondSchema: ReadonlyArray<string>
}

const FORMATS: ReadonlyArray<readonly [string, Format]> = [
  [
    "findings.schema.json",
    {
      parse: (text) => parseFindingsFile(text, "findings.json", "paths"),
      keys: FINDINGS_FILE_KEYS,
      beyondSchema: [
        "観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください",
        "ファイルを相対パスで書いてください",
        "終了行が開始行より前です",
        "終了列が開始列より前です"
      ]
    }
  ],
  [
    "changes.schema.json",
    {
      parse: (text) => parseDiffSpec(text, "changes.json"),
      keys: CHANGES_FILE_KEYS,
      beyondSchema: [
        "ワークスペース内のフォルダを相対パスで書いてください",
        "状態のフォルダ内のファイルを相対パスで書いてください",
        "変更後のファイルパスが複数の変更で重複しています"
      ]
    }
  ]
]

const TOGETHER =
  "skills/reviewdesk-record/schemasと、src/core/findings.tsとsrc/core/diff-spec.tsを、同じ変更で直す。エージェントはJSON Schemaを見て書き、書き出しスクリプトは後の2つと同じ決まりで読む。JSON Schemaで表せない決まりなら、このテストのbeyondSchemaに足す"

const readDocument = (file: string): Schema.JsonObject =>
  Schema.decodeSync(Schema.fromJsonString(Schema.JsonObject))(readFileSync(resolve(SKILLS, "reviewdesk-record/schemas", file), "utf8"))

const isJsonObject = Schema.is(Schema.JsonObject)

const isJsonArray = Schema.is(Schema.Array(Schema.Json))

const keySets = (json: Schema.Json): ReadonlyArray<string> => {
  if (isJsonArray(json)) return json.flatMap((item) => keySets(item))

  if (!isJsonObject(json)) return []

  const { properties } = json
  const own = isJsonObject(properties) ? [Object.keys(properties).toSorted().join("、")] : []

  return [...own, ...Object.values(json).flatMap((value) => keySets(value))]
}

const contractTexts = CASES.flatMap(({ files }) =>
  Object.values(files).flatMap((contents) =>
    Result.match(decodeText(Buffer.from(contents)), { onFailure: () => [], onSuccess: (text) => [text] })
  )
)

describe.each(FORMATS)("%sと読み取り関数", (file, { parse: read, keys, beyondSchema }) => {
  const document = readDocument(file)

  const schema = Schema.toType(
    SchemaRepresentation.fromJsonSchemaDocument(JsonSchema.fromSchemaDraft2020_12(document), { patterns: "apply" })
  )

  const decode = Schema.decodeUnknownResult(Schema.fromJsonString(schema), { onExcessProperty: "error" })

  it("書ける項目の名前が同じ", () => {
    expect(new Set(keySets(document)), `項目の名前が違う。${TOGETHER}`).toStrictEqual(
      new Set(Object.values(keys).map((own) => own.toSorted().join("、")))
    )
  })

  it("JSON Schemaどおりのファイルを拒む理由は、JSON Schemaで表せない決まりだけにする", () => {
    const samples = Effect.runSync(Arbitrary.sampleEffect(Arbitrary.schema(schema), { seed: 1, count: 500 }))
    const followed = [...samples.map((json) => JSON.stringify(json)), ...contractTexts.filter((text) => Result.isSuccess(decode(text)))]
    const errors = followed.flatMap((text) => Result.match(read(text), { onFailure: (all) => all, onSuccess: () => [] }))

    expect(
      errors.filter((error) => !beyondSchema.some((reason) => error.includes(reason))).slice(0, 5),
      `読み取り関数だけが拒む。${TOGETHER}`
    ).toStrictEqual([])
  })

  it("読み取り関数が受け付けるファイルを、JSON Schemaも受け付ける", () => {
    const accepted = contractTexts.filter((text) => Result.isSuccess(read(text)))

    expect(accepted).not.toStrictEqual([])
    expect(
      accepted.filter((text) => Result.isFailure(decode(text))),
      `JSON Schemaだけが拒む。${TOGETHER}`
    ).toStrictEqual([])
  })
})
