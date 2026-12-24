import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join, resolve } from "node:path"
import { Schema } from "effect"
import { afterAll, describe, expect, it } from "vitest"
import { parse } from "yaml"
import { prereleaseVersion } from "./release/version.ts"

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

  it("書き込みの権限を持つのは、tagとprereleaseのcontentsだけ", () => {
    expect(writePermissions(workflow)).toStrictEqual(["tag: contents", "prerelease: contents"])
  })
})

const FAKE_GH = `#!/bin/sh
case "$1 $2" in
  "release view") [ "$RELEASE_EXISTS" = yes ] ;;
  "release list") printf '%s\\n' $RELEASED ;;
  "release create") echo "$*" ;;
  "api repos/{owner}/{repo}/contents/package.json?ref=$GITHUB_SHA") echo 0.1.0 ;;
  "api repos/{owner}/{repo}/contents/.github") echo "$MAIN_WORKFLOWS" ;;
  "api repos/{owner}/{repo}/git/ref/tags/"*) echo "$TAGGED" ;;
  "api repos/{owner}/{repo}/git/refs")
    if [ -n "$REFUSAL" ]; then
      echo "$REFUSAL" >&2
      exit 1
    fi
    echo "$*"
    ;;
  *) exit 64 ;;
esac
`

const FAKE_NODE = `#!/bin/sh
case "$1" in
  scripts/release-version.ts) printf 0.1.3 ;;
  scripts/release-notes.ts) echo "$*" ;;
  *) exit 64 ;;
esac
`

const FORBIDDEN = "gh: Resource not accessible by integration (HTTP 403)"

const ALREADY_EXISTS = "gh: Reference already exists (HTTP 422)"

interface StepEnv {
  readonly MAIN_WORKFLOWS?: string
  readonly PREVIOUS?: string
  readonly REFUSAL?: string
  readonly RELEASED?: string
  readonly RELEASE_EXISTS?: string
  readonly TAGGED?: string
}

const PATH = process.env["PATH"] ?? ""

const createRepository = (repository: string) => {
  const git = (...args: ReadonlyArray<string>): string =>
    execFileSync("git", ["-c", "user.name=test", "-c", "user.email=test@example.com", ...args], {
      cwd: repository,
      encoding: "utf8",
      env: { PATH }
    }).trim()

  mkdirSync(join(repository, ".github/workflows"), { recursive: true })
  writeFileSync(join(repository, ".github/workflows/ci.yml"), "name: CI\n")
  git("init", "--quiet", "--initial-branch=main")
  git("add", ".")

  for (const tag of ["v0.1.1", "v0.1.2"]) {
    git("commit", "--quiet", "--allow-empty", `--message=${tag}`)
    git("tag", tag)
  }

  git("switch", "--quiet", "--create=topic")
  git("commit", "--quiet", "--allow-empty", "--message=topic")
  git("switch", "--quiet", "main")
  git("merge", "--quiet", "--no-ff", "--message=v0.1.3", "topic")

  return { commit: git("rev-parse", "HEAD"), workflows: git("rev-parse", "HEAD:.github/workflows") }
}

const createCommands = (bin: string): void => {
  mkdirSync(bin)
  writeFileSync(join(bin, "gh"), FAKE_GH, { mode: 0o755 })
  writeFileSync(join(bin, "node"), FAKE_NODE, { mode: 0o755 })
}

describe.runIf(process.platform !== "win32")("mainのコミットのプレリリース", () => {
  const folder = mkdtempSync(join(tmpdir(), "reviewdesk-prerelease-"))
  const bin = join(folder, "bin")
  const repository = join(folder, "repository")
  const { commit, workflows } = createRepository(repository)

  createCommands(bin)

  afterAll(() => {
    rmSync(folder, { recursive: true, force: true })
  })

  const runLastScript = (job: string, env: StepEnv) => {
    const output = join(folder, "output.txt")
    const script = jobRuns(readWorkflow("ci"), job).at(-1) ?? ""

    writeFileSync(output, "")

    const { status, stdout } = spawnSync("bash", ["-e", "-o", "pipefail", "-c", script], {
      cwd: repository,
      encoding: "utf8",
      env: {
        PATH: `${bin}${delimiter}${PATH}`,
        RUNNER_TEMP: folder,
        GITHUB_OUTPUT: output,
        GITHUB_STEP_SUMMARY: join(folder, "summary.md"),
        GITHUB_SHA: commit,
        VSIX: "reviewdesk-0.1.3.vsix",
        TAG: "v0.1.3",
        ...env
      }
    })

    return { status, stdout, output: readFileSync(output, "utf8") }
  }

  const tagged = `tag=v${prereleaseVersion("0.1.0", 3)}\n`

  it("mainのコミットの数から決めたタグを、マージしたコミットに付ける", () => {
    expect(runLastScript("tag", {})).toStrictEqual({
      status: 0,
      stdout: `api repos/{owner}/{repo}/git/refs -f ref=refs/tags/v0.1.3 -f sha=${commit} --silent\n`,
      output: tagged
    })
  })

  it("再実行で、同じコミットにタグが付いていれば、そのタグを使う", () => {
    expect(runLastScript("tag", { REFUSAL: ALREADY_EXISTS, TAGGED: commit })).toStrictEqual({ status: 0, stdout: "", output: tagged })
  })

  it("タグを付ける前にmainの.github/workflowsが変わって断られた時は、理由を出し、プレリリースを出さずに成功で終える", () => {
    const { status, stdout, output } = runLastScript("tag", { REFUSAL: FORBIDDEN, MAIN_WORKFLOWS: "changed" })

    expect(status).toBe(0)
    expect(stdout).toContain("::notice title=v0.1.3のプレリリースは出しません::")
    expect(output).toBe("")
  })

  it.each([
    ["mainの.github/workflowsが同じなのに断られた時", { REFUSAL: FORBIDDEN, MAIN_WORKFLOWS: workflows }],
    ["同じ名前のタグが別のコミットにある時", { REFUSAL: ALREADY_EXISTS, TAGGED: "other", MAIN_WORKFLOWS: "changed" }]
  ])("%sは、失敗にする", (_, env) => {
    expect(runLastScript("tag", env)).toStrictEqual({ status: 1, stdout: "", output: "" })
  })

  it.each([
    ["1つ前のタグ", "v0.1.2 v0.1.1", "v0.1.2"],
    ["プレリリースになっていないタグを飛ばした、その前のタグ", "v0.1.1", "v0.1.1"],
    ["空(まだプレリリースが無い時)", "", ""]
  ])("リリースノートの始まりは、%sにする", (_, released, previous) => {
    expect(runLastScript("release-notes", { RELEASED: released })).toStrictEqual({
      status: 0,
      stdout: "",
      output: `tag=v0.1.3\nprevious=${previous}\n`
    })
  })

  it("付けておいたタグで、.vsixとreviewdesk-viewer.htmlを添付して出す", () => {
    const { status, stdout } = runLastScript("prerelease", { PREVIOUS: "v0.1.2" })

    expect(status).toBe(0)
    expect(stdout).toContain("release create v0.1.3 reviewdesk-0.1.3.vsix reviewdesk-viewer.html --verify-tag --prerelease ")
    expect(stdout).toContain(" --notes-start-tag v0.1.2\n")
    expect(runLastScript("prerelease", {}).stdout).not.toContain("--notes-start-tag")
  })

  it("同じタグのReleaseがあれば、何も出さずに成功で終える", () => {
    const { status, stdout } = runLastScript("prerelease", { RELEASE_EXISTS: "yes" })

    expect(status).toBe(0)
    expect(stdout).not.toContain("release create")
  })
})
