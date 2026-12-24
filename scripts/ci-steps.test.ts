import { spawnSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { Schema } from "effect"
import { afterAll, describe, expect, it } from "vitest"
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

  it("checkが.vsixとreviewdesk-viewer.htmlを成果物に残し、prereleaseが両方を受け取る", () => {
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
  })

  it("全件のミューテーションテストは、mizchi/mutatorのActionで、Nixの開発環境のmutatorを動かす", () => {
    const commands = mutatorSteps(readWorkflow("mutation"), "mutation").map((step) => step.with?.command)

    expect(commands).toStrictEqual(["nix develop --command bash scripts/mutator-ci.sh"])
  })

  it("書き込みの権限を持つのは、prereleaseのcontentsだけ", () => {
    expect(writePermissions(workflow)).toStrictEqual(["prerelease: contents"])
  })
})

const FAKE_GH = `#!/bin/sh
case "$1 $2" in
  "release view") [ "$RELEASED" = yes ] ;;
  "release create")
    if [ -n "$REFUSAL" ]; then
      echo "$REFUSAL" >&2
      exit 1
    fi
    echo "$*"
    ;;
  *"?ref=$GITHUB_SHA") echo "$COMMIT_WORKFLOWS" ;;
  *) echo "$MAIN_WORKFLOWS" ;;
esac
`

const FORBIDDEN = "HTTP 403: Resource not accessible by integration (https://api.github.com/repos/o/r/releases)"

const SERVER_ERROR = "HTTP 500: Internal Server Error (https://api.github.com/repos/o/r/releases)"

interface GitHubState {
  readonly RELEASED?: string
  readonly REFUSAL?: string
  readonly COMMIT_WORKFLOWS?: string
  readonly MAIN_WORKFLOWS?: string
  readonly PREVIOUS?: string
}

describe.runIf(process.platform !== "win32")("プレリリースを出すステップ", () => {
  const folder = mkdtempSync(join(tmpdir(), "reviewdesk-prerelease-"))
  const [script = ""] = jobRuns(readWorkflow("ci"), "prerelease")

  writeFileSync(join(folder, "gh"), FAKE_GH, { mode: 0o755 })

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true })
  })

  const publish = (state: GitHubState) => {
    const { status, stdout } = spawnSync("bash", ["-e", "-c", script], {
      cwd: folder,
      encoding: "utf8",
      env: {
        PATH: `${folder}${delimiter}${process.env["PATH"] ?? ""}`,
        RUNNER_TEMP: folder,
        GITHUB_SHA: "abc123",
        VSIX: "reviewdesk-0.1.2.vsix",
        TAG: "v0.1.2",
        PREVIOUS: "v0.1.1",
        ...state
      }
    })

    return { status, stdout }
  }

  it(".vsixとreviewdesk-viewer.htmlを添付して、前のプレリリースからのリリースノートで出す", () => {
    const { status, stdout } = publish({})

    expect(status).toBe(0)
    expect(stdout).toContain("release create v0.1.2 reviewdesk-0.1.2.vsix reviewdesk-viewer.html --prerelease --target abc123 ")
    expect(stdout).toContain(" --notes-start-tag v0.1.1\n")
  })

  it("前のプレリリースが無ければ、始まりのタグを渡さずに出す", () => {
    const { status, stdout } = publish({ PREVIOUS: "" })

    expect(status).toBe(0)
    expect(stdout).toContain("release create v0.1.2 ")
    expect(stdout).not.toContain("--notes-start-tag")
  })

  it("同じタグのプレリリースがあれば、何も出さずに成功で終える", () => {
    const { status, stdout } = publish({ RELEASED: "yes" })

    expect(status).toBe(0)
    expect(stdout).not.toContain("release create")
  })

  it("検査の間にmainの.github/workflowsが変わって断られた時は、理由を出して成功で終える", () => {
    const { status, stdout } = publish({ REFUSAL: FORBIDDEN, COMMIT_WORKFLOWS: "before", MAIN_WORKFLOWS: "after" })

    expect(status).toBe(0)
    expect(stdout).toContain("::notice title=v0.1.2のプレリリースは出しません::")
  })

  it.each([
    ["mainの.github/workflowsが同じなのに断られた時", { REFUSAL: FORBIDDEN, COMMIT_WORKFLOWS: "same", MAIN_WORKFLOWS: "same" }],
    ["他のエラーの時", { REFUSAL: SERVER_ERROR, COMMIT_WORKFLOWS: "before", MAIN_WORKFLOWS: "after" }]
  ])("%sは、失敗にする", (_, state) => {
    const { status, stdout } = publish(state)

    expect(status).toBe(1)
    expect(stdout).not.toContain("::notice")
  })
})
