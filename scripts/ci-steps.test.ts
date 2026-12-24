import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const PackageJson = Schema.fromJsonString(Schema.Struct({ scripts: Schema.Struct({ check: Schema.String }) }))

const Step = Schema.Struct({
  run: Schema.optional(Schema.String),
  uses: Schema.optional(Schema.String),
  with: Schema.optional(
    Schema.Struct({
      name: Schema.optional(Schema.String),
      path: Schema.optional(Schema.String),
      archive: Schema.optional(Schema.Boolean),
      command: Schema.optional(Schema.String)
    })
  )
})

const Permissions = Schema.Record(Schema.String, Schema.String)

const Workflow = Schema.Struct({
  permissions: Permissions,
  jobs: Schema.Record(
    Schema.String,
    Schema.Struct({ name: Schema.String, permissions: Schema.optional(Permissions), steps: Schema.Array(Step) })
  )
})

const Ruleset = Schema.fromJsonString(
  Schema.Struct({
    rules: Schema.Array(
      Schema.Struct({
        parameters: Schema.optional(
          Schema.Struct({ required_status_checks: Schema.optional(Schema.Array(Schema.Struct({ context: Schema.String }))) })
        )
      })
    )
  })
)

const requiredChecks = (ruleset: string): ReadonlyArray<string> =>
  Schema.decodeSync(Ruleset)(ruleset).rules.flatMap((rule) => (rule.parameters?.required_status_checks ?? []).map((check) => check.context))

const readWorkflow = (name: string): string => readFileSync(resolve(REPO_ROOT, `.github/workflows/${name}.yml`), "utf8")

const jobNames = (workflow: string): ReadonlyArray<string> =>
  Object.values(Schema.decodeUnknownSync(Workflow)(parse(workflow)).jobs).map((job) => job.name)

const checkSteps = (packageJson: string): ReadonlyArray<string> =>
  Schema.decodeSync(PackageJson)(packageJson)
    .scripts.check.split("&&")
    .map((step) => step.trim().replace(/^pnpm -s /u, "pnpm "))

const jobSteps = (workflow: string, job: string): ReadonlyArray<typeof Step.Type> =>
  Schema.decodeUnknownSync(Workflow)(parse(workflow)).jobs[job]?.steps ?? []

const jobRuns = (workflow: string, job: string): ReadonlyArray<string> =>
  jobSteps(workflow, job).flatMap((step) => (step.run === undefined ? [] : [step.run.trim()]))

const mutatorSteps = (workflow: string, job: string): ReadonlyArray<typeof Step.Type> =>
  jobSteps(workflow, job).filter((step) => step.uses?.startsWith("mizchi/mutator@") === true)

const plainUploads = (workflow: string, job: string): ReadonlyArray<string | undefined> =>
  jobSteps(workflow, job)
    .filter((step) => step.uses?.startsWith("actions/upload-artifact@") === true && step.with?.archive === false)
    .map((step) => step.with?.path)

const reusedChecks = (script: string): ReadonlyArray<string> => /^for check in (.+); do$/mu.exec(script)?.[1]?.split(" ") ?? []

const markedChecks = (workflow: string, job: string): ReadonlyArray<string> =>
  jobSteps(workflow, job).flatMap((step) => /outputs\.(\w+)_mark/u.exec(step.with?.name ?? "")?.[1] ?? [])

const writtenScopes = (owner: string, permissions: typeof Permissions.Type = {}): ReadonlyArray<string> =>
  Object.entries(permissions).flatMap(([scope, access]) => (access === "write" ? [`${owner}: ${scope}`] : []))

const writePermissions = (workflow: string): ReadonlyArray<string> => {
  const { permissions, jobs } = Schema.decodeUnknownSync(Workflow)(parse(workflow))

  return [...writtenScopes("workflow", permissions), ...Object.entries(jobs).flatMap(([job, own]) => writtenScopes(job, own.permissions))]
}

describe("CIのステップ", () => {
  const steps = checkSteps(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))
  const workflow = readWorkflow("ci")

  it("pnpm checkの検査を読み取れる", () => {
    expect(steps).toContain("pnpm lint")
  })

  it.each(["check", "windows"])("%sのジョブは、pnpm checkの検査を全部、1つずつのステップで動かす", (job) => {
    expect(steps.filter((step) => !jobRuns(workflow, job).includes(step))).toStrictEqual([])
  })

  it("マージの条件のチェックは、ジョブを飛ばした時も同じ名前で報告されるよう、matrixで埋めないジョブの名前にある", () => {
    const required = requiredChecks(readFileSync(resolve(REPO_ROOT, ".github/settings/ruleset-main.json"), "utf8"))
    const names = new Set([...jobNames(workflow), ...jobNames(readWorkflow("security"))])

    expect(required).toContain("check (Linux)")
    expect(required.filter((check) => !names.has(check))).toStrictEqual([])
  })

  it("checkが.vsixとreviewdesk-viewer.htmlを成果物に残し、prereleaseが両方を受け取って添付する", () => {
    expect(plainUploads(workflow, "check")).toStrictEqual(["*.vsix", "dist/reviewdesk-viewer.html"])

    const downloads = jobSteps(workflow, "prerelease")
      .filter((step) => step.uses?.startsWith("actions/download-artifact@") === true)
      .map((step) => step.with?.name)

    expect(downloads).toContain("reviewdesk-viewer.html")

    const releaseCreates = jobRuns(workflow, "prerelease")
      .flatMap((run) => run.split("\n"))
      .map((line) => line.trim())
      .filter((line) => line.startsWith("gh release create "))

    expect(releaseCreates.length).toBeGreaterThan(0)

    for (const command of releaseCreates) {
      expect(command).toContain('"$VSIX"')
      expect(command).toContain("reviewdesk-viewer.html")
    }
  })

  it("前に通ったかを判定する検査は、どれも、通った時に印を残す", () => {
    const checks = reusedChecks(readFileSync(resolve(REPO_ROOT, "scripts/ci-reuse.sh"), "utf8"))
    const marks = ["check", "windows"].flatMap((job) => markedChecks(workflow, job))

    expect(checks).toContain("linux")
    expect(marks.toSorted()).toStrictEqual(checks.toSorted())
  })

  it("全件のミューテーションテストは、mizchi/mutatorのActionで、Nixの開発環境のmutatorを動かす", () => {
    const commands = mutatorSteps(readWorkflow("mutation"), "mutation").map((step) => step.with?.command)

    expect(commands).toStrictEqual(["nix develop --command bash scripts/mutator-ci.sh"])
  })

  it("書き込みの権限を持つのは、prereleaseのcontentsだけ", () => {
    expect(writePermissions(workflow)).toStrictEqual(["prerelease: contents"])
  })
})
