import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { JsonSchema, Result, Schema, SchemaRepresentation } from "effect"
import { describe, expect, it } from "vitest"
import { parseDiffSpec } from "../src/core/diff-spec.ts"
import { parseFindingsFile } from "../src/core/findings.ts"
import { decodeText } from "../src/core/text.ts"
import { CASES } from "./runtimes-contract/cases.ts"

const SKILL = resolve(import.meta.dirname, "../skills/reviewdesk-record")

const TOGETHER =
  "skills/reviewdesk-recordのschemasとSKILL.md、src/core/findings.ts、src/core/diff-spec.tsを、同じ変更で直します。エージェントは、前の2つを見てJSONを書き、書き出しスクリプトは、後の2つと同じ決まりで読みます"

type JsonRecord = Readonly<Record<string, Schema.Json>>

interface Input {
  readonly file: string
  readonly option: string
  readonly list: string
  readonly around: JsonRecord
  readonly parse: (text: string) => Result.Result<unknown, ReadonlyArray<string>>
  readonly beyondSchema: ReadonlyArray<string>
}

const INPUTS: ReadonlyArray<Input> = [
  {
    file: "findings.schema.json",
    option: "--findings",
    list: "findings",
    around: {},
    parse: (text) => parseFindingsFile(text, "f", "paths"),
    beyondSchema: [
      "観点ファイルを、ワークスペースからの相対パスか絶対パスで書いてください",
      "ファイルを相対パスで書いてください",
      "終了行が開始行より前です",
      "終了列が開始列より前です"
    ]
  },
  {
    file: "changes.schema.json",
    option: "--changes",
    list: "changes",
    around: { before: { folder: "before" }, after: { folder: "after" } },
    parse: (text) => parseDiffSpec(text, "c"),
    beyondSchema: [
      "ワークスペース内のフォルダを相対パスで書いてください",
      "状態のフォルダ内のファイルを相対パスで書いてください",
      "絶対URIではありません",
      "変更後のファイルパスが複数の変更で重複しています"
    ]
  }
]

const isJsonObject = Schema.is(Schema.JsonObject)

const isJsonArray = Schema.is(Schema.Array(Schema.Json))

const readJson = Schema.decodeResult(Schema.fromJsonString(Schema.Json))

const acceptsBySchema = ({ file }: Input): ((json: Schema.Json) => boolean) => {
  const document = Schema.decodeSync(Schema.fromJsonString(Schema.JsonObject))(readFileSync(resolve(SKILL, "schemas", file), "utf8"))
  const schema = SchemaRepresentation.fromJsonSchemaDocument(JsonSchema.fromSchemaDraft2020_12(document), { patterns: "apply" })
  const decode = Schema.decodeUnknownResult(Schema.toType(schema), { onExcessProperty: "error" })

  return (json) => Result.isSuccess(decode(json))
}

const contractInputs = ({ option }: Input): ReadonlyArray<Schema.Json> =>
  CASES.flatMap(({ files, steps }) => {
    const names = new Set(steps.flatMap((step) => step.filter((_, at) => step[at - 1] === option)))

    return Object.entries(files).flatMap(([name, contents]) => {
      const text = names.has(name) ? Result.getOrUndefined(decodeText(Buffer.from(contents))) : undefined
      const json = text === undefined ? undefined : Result.getOrUndefined(readJson(text))

      return json === undefined ? [] : [json]
    })
  })

const withEachItem = ({ list, around }: Input, json: Schema.Json): ReadonlyArray<Schema.Json> => {
  const items = isJsonObject(json) ? json[list] : undefined
  const holding = (outside: JsonRecord, ...held: ReadonlyArray<Schema.Json>) => ({ ...outside, [list]: held })

  return isJsonObject(json) && isJsonArray(items) ? [json, holding(json), ...items.map((item) => holding(around, item))] : [json]
}

const errorsOf = ({ parse }: Input, json: Schema.Json): ReadonlyArray<string> =>
  Result.match(parse(JSON.stringify(json)), { onFailure: (errors) => errors, onSuccess: () => [] })

const reasonOf = (error: string): string | undefined =>
  error
    .replace(/\(.*\)$/su, "")
    .split(": ")
    .at(-1)

const skillExamples = ({ list }: Input): ReadonlyArray<Schema.Json> =>
  [...readFileSync(resolve(SKILL, "SKILL.md"), "utf8").matchAll(/^```json\n(.*?)\n```$/gmsu)].flatMap(([, example = ""]) => {
    const json = Result.getOrThrow(readJson(example))

    return isJsonObject(json) && list in json ? [json] : []
  })

describe.each(INPUTS.map((input) => [input.file, input.option, input] as const))("%sと%sのパーサー", (_file, _option, input) => {
  const accepts = acceptsBySchema(input)
  const judge = (json: Schema.Json) => ({ json, accepted: accepts(json), errors: errorsOf(input, json) })
  const judged = contractInputs(input).flatMap((json) => withEachItem(input, json).map((part) => judge(part)))

  it("契約テストの入力のうち、パーサーが受け付けるものを、JSON Schemaも受け付ける", () => {
    const readable = judged.filter(({ errors }) => errors.length === 0)

    expect(readable).not.toStrictEqual([])
    expect(
      readable.filter(({ accepted }) => !accepted),
      `JSON Schemaだけが拒む入力があります。${TOGETHER}`
    ).toStrictEqual([])
  })

  it("契約テストの入力のうち、パーサーだけが拒むものは、JSON Schemaで表せない決まりに反するものだけである", () => {
    const reasons = judged.filter(({ accepted }) => accepted).flatMap(({ errors }) => errors.map((error) => reasonOf(error)))

    expect(
      new Set(reasons),
      `パーサーだけが拒む理由が、一覧と違います。${TOGETHER}。JSON Schemaで表せない決まりを変えた時は、このテストのbeyondSchemaも直します`
    ).toStrictEqual(new Set(input.beyondSchema))
  })

  it("SKILL.mdの例を、どちらも受け付ける", () => {
    const examples = skillExamples(input)

    expect(examples).toHaveLength(1)
    expect(
      examples.map((json) => judge(json)),
      `SKILL.mdの例を読めません。${TOGETHER}`
    ).toStrictEqual(examples.map((json) => ({ json, accepted: true, errors: [] })))
  })
})
