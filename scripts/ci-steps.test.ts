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

const Workflow = Schema.Struct({
  jobs: Schema.Record(Schema.String, Schema.Struct({ steps: Schema.Array(Step) }))
})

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

describe("CIのステップ", () => {
  const steps = checkSteps(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))
  const workflow = readFileSync(resolve(REPO_ROOT, ".github/workflows/ci.yml"), "utf8")

  it("pnpm checkの検査を読み取れる", () => {
    expect(steps).toContain("pnpm lint")
  })

  it.each(["check", "windows"])("%sのジョブは、pnpm checkの検査を全部、1つずつのステップで動かす", (job) => {
    expect(steps.filter((step) => !jobRuns(workflow, job).includes(step))).toStrictEqual([])
  })

  it("checkが.vsixとreviewdesk-viewer.htmlを成果物に残し、prereleaseが両方を受け取って添付する", () => {
    const uploads = jobSteps(workflow, "check")
      .filter((step) => step.uses?.startsWith("actions/upload-artifact@") === true)
      .map((step) => ({ path: step.with?.path, archive: step.with?.archive }))

    expect(uploads).toStrictEqual([
      { path: "*.vsix", archive: false },
      { path: "dist/reviewdesk-viewer.html", archive: false }
    ])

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

  it("ミュータントのキャッシュを共有するため、PRと全件のミューテーションテストは、同じmizchi/mutatorのActionで、Nixの開発環境のmutatorを動かす", () => {
    const mutationWorkflow = readFileSync(resolve(REPO_ROOT, ".github/workflows/mutation.yml"), "utf8")

    const mutators = [...mutatorSteps(mutationWorkflow, "mutation-diff"), ...mutatorSteps(mutationWorkflow, "mutation")]

    expect(mutators.map((step) => step.with?.command)).toStrictEqual([
      "nix develop --command bash scripts/mutator-ci.sh",
      "nix develop --command bash scripts/mutator-ci.sh"
    ])
    expect(mutators[1]?.uses).toBe(mutators[0]?.uses)
  })
})
