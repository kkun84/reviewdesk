import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const PluginSchema = Schema.fromJsonString(
  Schema.Struct({
    definitions: Schema.Struct({
      effectLanguageServicePluginDiagnosticSeverityDefinition: Schema.Struct({
        properties: Schema.Record(Schema.String, Schema.Struct({ default: Schema.String, description: Schema.String }))
      })
    })
  })
)

const { properties } = Schema.decodeSync(PluginSchema)(readFileSync(resolve(REPO_ROOT, "node_modules/@effect/tsgo/schema.json"), "utf8"))
  .definitions.effectLanguageServicePluginDiagnosticSeverityDefinition

const CONFIG = readFileSync(resolve(REPO_ROOT, "tsconfig.base.json"), "utf8")

const isDecided = (name: string): boolean => new RegExp(`^ {10}"${name}": "(?:error|off)",?$`, "mu").test(CONFIG)

const undecided = Object.entries(properties)
  .filter(([name, diagnostic]) => diagnostic.default === "off" && !diagnostic.description.startsWith("Deprecated") && !isDecided(name))
  .map(([name]) => name)

describe("Effectの診断", () => {
  it("既定で働かない全ての診断を、使うか外すかをtsconfig.base.jsonに書く", () => {
    expect(
      undecided,
      "@effect/tsgoを上げて増えた診断は、黙って働かないままになります。違反の数を見て、tsconfig.base.jsonのdiagnosticSeverityにerrorで足すか、すぐ上に理由を書いてoffで足します"
    ).toStrictEqual([])
  })
})
