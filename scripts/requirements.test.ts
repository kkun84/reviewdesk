import { existsSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { USE_CASES } from "../src/core/use-cases.ts"
import { ID_PREFIX, REQUIREMENTS, type Requirement, type Verification } from "./requirements.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const present = (path: string): boolean => existsSync(resolve(REPO_ROOT, path))

const ArchitectureRules = Schema.fromJsonString(Schema.Struct({ rules: Schema.Array(Schema.Struct({ id: Schema.String })) }))

const architectureIds: ReadonlySet<string> = new Set(
  Schema.decodeSync(ArchitectureRules)(read("architecture.rules.json")).rules.map((rule) => rule.id)
)

const LINT_CONFIGS = { fallow: ".fallowrc.json", oxlint: "oxlint.config.ts" } as const

const missing = (path: string): ReadonlyArray<string> => (present(path) ? [] : [`${path}がありません`])

const lintProblems = (source: "architecture" | "fallow" | "oxlint" | "custom", rule: string): ReadonlyArray<string> => {
  if (source === "architecture") return architectureIds.has(rule) ? [] : [`architecture.rules.jsonにルール${rule}がありません`]

  if (source === "custom") return missing(`scripts/lint/${rule}`)

  const config = LINT_CONFIGS[source]

  return read(config).includes(`"${rule}"`) ? [] : [`${config}にルール${rule}の設定がありません`]
}

const e2eProblems = (file: string): ReadonlyArray<string> =>
  file.startsWith("e2e/") && file.endsWith(".spec.ts") ? missing(file) : [`${file}は、e2eの下の.spec.tsではありません`]

const validationProblems = (doc: string, heading: string): ReadonlyArray<string> => {
  if (!present(doc)) return missing(doc)

  return read(doc).split("\n").includes(heading) ? [] : [`${doc}に見出し${heading}がありません`]
}

const problemsOf = (verification: Verification): ReadonlyArray<string> => {
  if (verification.kind === "type") return missing(verification.module)

  if (verification.kind === "test") return missing(verification.file)

  if (verification.kind === "e2e") return e2eProblems(verification.file)

  if (verification.kind === "lint") return lintProblems(verification.source, verification.rule)

  if (verification.kind === "unverified") return verification.reason.trim() === "" ? ["unverifiedに理由がありません"] : []

  return validationProblems(verification.doc, verification.heading)
}

const requirementProblems = (requirement: Requirement): ReadonlyArray<string> => [
  ...(requirement.id.startsWith(ID_PREFIX[requirement.category]) ? [] : [`IDが${ID_PREFIX[requirement.category]}で始まっていません`]),
  ...(requirement.statement.trim() === "" ? ["要件の文が空です"] : []),
  ...(requirement.verifications.length === 0 ? ["検証の手段がありません"] : []),
  ...(requirement.category !== "need" && requirement.verifications.some((verification) => verification.kind === "validation-only")
    ? ["validation-onlyは、要求だけに使えます"]
    : []),
  ...requirement.verifications.flatMap((verification) => problemsOf(verification))
]

const usedUseCases = new Set<string>(
  REQUIREMENTS.flatMap((requirement) => (requirement.category === "functional" ? requirement.useCases : []))
)

describe("要求と要件の検証台帳", () => {
  it("IDに重複が無い", () => {
    const ids: ReadonlyArray<string> = REQUIREMENTS.map((requirement) => requirement.id)

    expect(ids.filter((id, at) => ids.indexOf(id) !== at)).toStrictEqual([])
  })

  it("全てのユースケースを、機能要件のどれかが参照している", () => {
    expect(Object.keys(USE_CASES).filter((id) => !usedUseCases.has(id))).toStrictEqual([])
  })

  it("要求と機能要件と非機能要件が、それぞれある", () => {
    expect(new Set(REQUIREMENTS.map((requirement) => requirement.category))).toStrictEqual(
      new Set(["need", "functional", "non-functional"])
    )
  })

  it.each(REQUIREMENTS.map((requirement) => [requirement.id, requirementProblems(requirement)] as const))(
    "%sは、検証の手段を1つ以上持ち、参照先が実在する",
    (_id, problems) => {
      expect(problems).toStrictEqual([])
    }
  )
})

const BROKEN: ReadonlyArray<readonly [string, Verification]> = [
  ["無いtypeのモジュール", { kind: "type", module: "src/core/nope.ts" }],
  ["無いテストのファイル", { kind: "test", file: "src/core/nope.test.ts" }],
  ["e2eの下に無いファイル", { kind: "e2e", file: "scripts/use-cases.test.ts" }],
  ["無いe2eのファイル", { kind: "e2e", file: "e2e/nope.spec.ts" }],
  ["無いarchitectureのルール", { kind: "lint", source: "architecture", rule: "ARCH-NOPE-001" }],
  ["無い自作のlint", { kind: "lint", source: "custom", rule: "nope" }],
  ["設定に無いfallowのルール", { kind: "lint", source: "fallow", rule: "nope-rule" }],
  ["設定に無いoxlintのルール", { kind: "lint", source: "oxlint", rule: "nope-rule" }],
  ["理由の無いunverified", { kind: "unverified", reason: " " }],
  ["無い文書", { kind: "validation-only", doc: "docs/nope.md", heading: "## 目的" }],
  ["文書に無い見出し", { kind: "validation-only", doc: "docs/design.md", heading: "## 無い見出し" }]
]

describe("検証の参照先の検査", () => {
  it.each(BROKEN)("%sは、問題として挙げる", (_label, verification) => {
    expect(problemsOf(verification)).not.toStrictEqual([])
  })

  it("validation-onlyは、要求以外では問題として挙げる", () => {
    const requirement: Requirement = {
      id: "NFR-X",
      category: "non-functional",
      statement: "検査の例",
      verifications: [{ kind: "validation-only", doc: "docs/design.md", heading: "## 目的" }]
    }

    expect(requirementProblems(requirement)).toStrictEqual(["validation-onlyは、要求だけに使えます"])
  })
})
