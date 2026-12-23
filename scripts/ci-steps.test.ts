import { readdirSync, readFileSync } from "node:fs"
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
  on: Schema.Record(Schema.String, Schema.Unknown),
  permissions: Permissions,
  jobs: Schema.Record(
    Schema.String,
    Schema.Struct({
      name: Schema.String,
      if: Schema.optional(Schema.String),
      permissions: Schema.optional(Permissions),
      steps: Schema.Array(Step)
    })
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

const workflowNames = readdirSync(resolve(REPO_ROOT, ".github/workflows")).map((file) => file.replace(/\.yml$/u, ""))

const FREE_WHILE_PRIVATE = new Set(["github.event.repository.private != true", "github.event_name == 'schedule'"])

const jobsBilledPerChange = (workflow: string): ReadonlyArray<string> => {
  const { on, jobs } = Schema.decodeUnknownSync(Workflow)(parse(workflow))

  if (Object.keys(on).every((event) => event === "schedule" || event === "workflow_dispatch")) return []

  return Object.values(jobs)
    .filter((job) => !(job.if ?? "").split("&&").some((condition) => FREE_WHILE_PRIVATE.has(condition.trim())))
    .map((job) => job.name)
}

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

const unzippedUploads = (workflow: string, job: string): ReadonlyArray<string | undefined> =>
  jobSteps(workflow, job)
    .filter((step) => step.uses?.startsWith("actions/upload-artifact@") === true && step.with?.archive === false)
    .map((step) => step.with?.path)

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

  it.each(workflowNames)("%sは、非公開の間、pushやプルリクエストのたびに料金のかかるジョブを動かさない", (name) => {
    expect(jobsBilledPerChange(readWorkflow(name))).toStrictEqual([])
  })

  it("マージの条件は、pnpm signoffが付けるsignoffと、プルリクエストで動くジョブの名前だけ", () => {
    const required = requiredChecks(readFileSync(resolve(REPO_ROOT, ".github/settings/ruleset-main.json"), "utf8"))
    const names = new Set(["signoff", ...jobNames(readWorkflow("security"))])

    expect(readFileSync(resolve(REPO_ROOT, "scripts/signoff.sh"), "utf8")).toContain("context=signoff ")
    expect(required).toContain("signoff")
    expect(required.filter((check) => !names.has(check))).toStrictEqual([])
  })

  it("checkが.vsixとreviewdesk-viewer.htmlを成果物に残し、prereleaseが両方を受け取って添付する", () => {
    expect(unzippedUploads(workflow, "check")).toStrictEqual(["*.vsix", "dist/reviewdesk-viewer.html"])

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

  it("全件のミューテーションテストは、mizchi/mutatorのActionで、Nixの開発環境のmutatorを動かす", () => {
    const commands = mutatorSteps(readWorkflow("mutation"), "mutation").map((step) => step.with?.command)

    expect(commands).toStrictEqual(["nix develop --command bash scripts/mutator-ci.sh"])
  })

  it("書き込みの権限を持つのは、prereleaseのcontentsだけ", () => {
    expect(writePermissions(workflow)).toStrictEqual(["prerelease: contents"])
  })
})
