import { existsSync, readdirSync, readFileSync } from "node:fs"
import { matchesGlob, resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { USE_CASES } from "../src/core/use-cases.ts"
import vitestConfig from "../vitest.config.ts"
import { ID_PREFIX, REQUIREMENTS, type Requirement, type Verification } from "./requirements.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const present = (path: string): boolean => existsSync(resolve(REPO_ROOT, path))

const ArchitectureRules = Schema.fromJsonString(Schema.Struct({ rules: Schema.Array(Schema.Struct({ id: Schema.String })) }))

const architectureIds: ReadonlySet<string> = new Set(
  Schema.decodeSync(ArchitectureRules)(read("architecture.rules.json")).rules.map((rule) => rule.id)
)

const OxlintConfig = Schema.fromJsonString(
  Schema.Struct({
    overrides: Schema.Array(
      Schema.Struct({ files: Schema.Array(Schema.String), rules: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)) })
    )
  })
)

const { overrides } = Schema.decodeSync(OxlintConfig)(read(".oxlintrc.json").replaceAll(/^\s*\/\/.*$/gmu, ""))

const oxlintProblems = (rule: string, files: string): ReadonlyArray<string> =>
  overrides.some((item) => item.files.includes(files) && (item.rules?.[rule] ?? "off") !== "off")
    ? []
    : [`.oxlintrc.jsonのoverridesの、filesに${files}を持つ項目に、ルール${rule}がありません`]

const missing = (path: string): ReadonlyArray<string> => (present(path) ? [] : [`${path}がありません`])

const lintProblems = (source: "architecture" | "custom", rule: string): ReadonlyArray<string> => {
  if (source === "architecture") return architectureIds.has(rule) ? [] : [`architecture.rules.jsonにルール${rule}がありません`]

  return missing(`scripts/lint/${rule}/cli.ts`)
}

const PackageJson = Schema.fromJsonString(Schema.Struct({ scripts: Schema.Record(Schema.String, Schema.String) }))

const { scripts } = Schema.decodeSync(PackageJson)(read("package.json"))

const checkCommands = new Set([...(scripts["check"] ?? "").matchAll(/pnpm -s (\S+)/gu)].map(([, name = ""]) => scripts[name]))

const runsInCheck = (file: string): boolean =>
  (vitestConfig.test?.include ?? []).some((pattern) => matchesGlob(file, pattern)) || checkCommands.has(`node ${file}`)

const testProblems = (file: string): ReadonlyArray<string> =>
  runsInCheck(file)
    ? missing(file)
    : [`${file}は、pnpm checkで動きません。.test.tsのファイルか、package.jsonのcheckが動かすスクリプトを書きます`]

const e2eProblems = (file: string): ReadonlyArray<string> =>
  file.startsWith("e2e/") && file.endsWith(".spec.ts") ? missing(file) : [`${file}は、e2eの下の.spec.tsではありません`]

const problemsOf = (verification: Verification): ReadonlyArray<string> => {
  if (verification.kind === "type") return missing(verification.module)

  if (verification.kind === "test") return testProblems(verification.file)

  if (verification.kind === "e2e") return e2eProblems(verification.file)

  if (verification.kind === "lint") {
    return verification.source === "oxlint"
      ? oxlintProblems(verification.rule, verification.files)
      : lintProblems(verification.source, verification.rule)
  }

  if (verification.kind === "unverified") return verification.reason.trim() === "" ? ["unverifiedに理由がありません"] : []

  return []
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

const customLints = readdirSync(resolve(REPO_ROOT, "scripts/lint"))
  .map((name) => `scripts/lint/${name}/cli.ts`)
  .filter((file) => present(file))

const lintCommands = new Set((scripts["lint"] ?? "").split(" && "))

describe("自作の検査", () => {
  it("scripts/lintの全てのcli.tsを、pnpm lintで動かす", () => {
    expect(customLints).not.toStrictEqual([])
    expect(
      customLints.filter((file) => !lintCommands.has(`node ${file}`)),
      "package.jsonのlintに「node <ファイル>」を&&でつないで足します。使わない検査なら、フォルダごと消します。lintに無い検査は、どこからも動かず、違反を見逃します"
    ).toStrictEqual([])
  })
})

const BROKEN: ReadonlyArray<readonly [string, Verification]> = [
  ["無いtypeのモジュール", { kind: "type", module: "src/core/nope.ts" }],
  ["無いテストのファイル", { kind: "test", file: "src/core/nope.test.ts" }],
  ["pnpm checkで動かないファイル", { kind: "test", file: "scripts/check-env.ts" }],
  ["e2eの下に無いファイル", { kind: "e2e", file: "scripts/use-cases.test.ts" }],
  ["無いe2eのファイル", { kind: "e2e", file: "e2e/nope.spec.ts" }],
  ["無いarchitectureのルール", { kind: "lint", source: "architecture", rule: "ARCH-NOPE-001" }],
  ["無い自作のlint", { kind: "lint", source: "custom", rule: "nope" }],
  ["設定に無いoxlintのルール", { kind: "lint", source: "oxlint", rule: "nope-rule", files: "src/core/**" }],
  ["他のフォルダにだけあるoxlintのルール", { kind: "lint", source: "oxlint", rule: "no-restricted-globals", files: "src/core/**" }],
  ["理由の無いunverified", { kind: "unverified", reason: " " }]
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
      verifications: [{ kind: "validation-only" }]
    }

    expect(requirementProblems(requirement)).toStrictEqual(["validation-onlyは、要求だけに使えます"])
  })
})
