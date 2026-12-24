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
      command: Schema.optional(Schema.String),
      "retention-days": Schema.optional(Schema.Finite),
      "time-budget": Schema.optional(Schema.Finite)
    })
  )
})

const Permissions = Schema.Record(Schema.String, Schema.String)

const Job = Schema.Struct({
  name: Schema.String,
  needs: Schema.optional(Schema.Array(Schema.String)),
  if: Schema.optional(Schema.String),
  "timeout-minutes": Schema.optional(Schema.Finite),
  permissions: Schema.optional(Permissions),
  steps: Schema.Array(Step)
})

const Workflow = Schema.Struct({
  on: Schema.Record(Schema.String, Schema.Unknown),
  permissions: Permissions,
  jobs: Schema.Record(Schema.String, Job)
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

const WORKFLOWS = resolve(REPO_ROOT, ".github/workflows")

const readWorkflow = (name: string): string => readFileSync(resolve(WORKFLOWS, `${name}.yml`), "utf8")

const decodeWorkflow = (workflow: string): typeof Workflow.Type => Schema.decodeUnknownSync(Workflow)(parse(workflow))

const allJobs = readdirSync(WORKFLOWS).flatMap((file) => {
  const { permissions, jobs } = decodeWorkflow(readFileSync(resolve(WORKFLOWS, file), "utf8"))

  return Object.entries(jobs).map(([name, job]) => ({ at: `${file}の${name}`, job, permissions: job.permissions ?? permissions }))
})

const jobNames = (workflow: string): ReadonlyArray<string> => Object.values(decodeWorkflow(workflow).jobs).map((job) => job.name)

const checkSteps = (packageJson: string): ReadonlyArray<string> =>
  Schema.decodeSync(PackageJson)(packageJson)
    .scripts.check.split("&&")
    .map((step) => step.trim().replace(/^pnpm -s /u, "pnpm "))

const jobSteps = (workflow: string, job: string): ReadonlyArray<typeof Step.Type> => decodeWorkflow(workflow).jobs[job]?.steps ?? []

const jobRuns = (workflow: string, job: string): ReadonlyArray<string> =>
  jobSteps(workflow, job).flatMap((step) => (step.run === undefined ? [] : [step.run.trim()]))

const uses = (step: typeof Step.Type, action: string): boolean => step.uses?.startsWith(`${action}@`) === true

const mutatorSteps = (workflow: string, job: string): ReadonlyArray<typeof Step.Type> =>
  jobSteps(workflow, job).filter((step) => uses(step, "mizchi/mutator"))

const writtenScopes = (owner: string, permissions: typeof Permissions.Type = {}): ReadonlyArray<string> =>
  Object.entries(permissions).flatMap(([scope, access]) => (access === "write" ? [`${owner}: ${scope}`] : []))

const writePermissions = (workflow: string): ReadonlyArray<string> => {
  const { permissions, jobs } = decodeWorkflow(workflow)

  return [...writtenScopes("workflow", permissions), ...Object.entries(jobs).flatMap(([job, own]) => writtenScopes(job, own.permissions))]
}

const PUSH_TO_MAIN = new Map([
  ["github.event_name", "push"],
  ["github.ref", "refs/heads/main"]
])

const holdsOnPushToMain = (clause: string): boolean => {
  const [, key = "", operator, value] = /^(\S+) (==|!=) '([^']*)'$/u.exec(clause.trim()) ?? expect.fail(`読めないifです: ${clause}`)

  return ((PUSH_TO_MAIN.get(key) ?? "") === value) === (operator === "==")
}

const runsOnPushToMain = (job: typeof Job.Type): boolean =>
  job.if === undefined || job.if.split("||").some((either) => either.split("&&").every((clause) => holdsOnPushToMain(clause)))

const waitsForCheck = (job?: typeof Job.Type): boolean => job?.needs?.includes("check") === true

const retentionDays = (job: typeof Job.Type): ReadonlyArray<number> =>
  job.steps.flatMap((step) => (uses(step, "actions/upload-artifact") ? [step.with?.["retention-days"] ?? Infinity] : []))

const mutationSeconds = (job?: typeof Job.Type) => ({
  budget: job?.steps.find((step) => uses(step, "mizchi/mutator"))?.with?.["time-budget"] ?? Infinity,
  timeout: (job?.["timeout-minutes"] ?? 0) * 60
})

const writesRepository = (permissions: typeof Permissions.Type): boolean =>
  Object.entries(permissions).some(([scope, access]) => access === "write" && scope !== "security-events")

const CODE_RUNNERS = /\b(?:bash|curl|git|node|npm|npx|nix|pnpm|python3?|sh|wget)\b|\bgh repo clone\b/u

const codeRunBy = (job: typeof Job.Type): ReadonlyArray<string> =>
  job.steps.flatMap((step) => {
    if (step.uses !== undefined) return uses(step, "actions/download-artifact") ? [] : [step.uses]

    return step.run?.split("\n").filter((line) => CODE_RUNNERS.test(line)) ?? []
  })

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

  it("プルリクエストで動かすジョブを、checkが変わったファイルから決めて渡す", () => {
    expect(
      jobRuns(workflow, "check"),
      "e2eとnixのジョブは、この出力が空だと、何が変わっても飛ばされます。checkのジョブで、ci-changes.tsの出力をGITHUB_OUTPUTに書きます"
    ).toContain('node scripts/ci-changes.ts >> "$GITHUB_OUTPUT"')
  })

  it("checkが.vsixとreviewdesk-viewer.htmlを成果物に残し、prereleaseが両方を受け取って添付する", () => {
    const uploads = jobSteps(workflow, "check")
      .filter((step) => uses(step, "actions/upload-artifact"))
      .map((step) => ({ path: step.with?.path, archive: step.with?.archive }))

    expect(uploads).toStrictEqual([
      { path: "*.vsix", archive: false },
      { path: "dist/reviewdesk-viewer.html", archive: false }
    ])

    const downloads = jobSteps(workflow, "prerelease")
      .filter((step) => uses(step, "actions/download-artifact"))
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

  it("書き込みの権限を持つジョブは、チェックアウトせず、リポジトリのコードを動かさない", () => {
    const writers = allJobs.filter(({ permissions }) => writesRepository(permissions))

    expect(writers.map(({ at }) => at)).toContain("ci.ymlのprerelease")
    expect(
      writers.flatMap(({ at, job }) => codeRunBy(job).map((code) => `${at}: ${code.trim()}`)),
      "書き込みの権限を持つジョブでコードを動かすと、依存パッケージや変更されたスクリプトにもその権限が渡ります。コードは読み取りだけの別のジョブで動かし、出来たファイルをactions/download-artifactで受け取ります"
    ).toStrictEqual([])
  })
})

describe("CIの料金と待ち時間", () => {
  const { check, prerelease, ...others } = decodeWorkflow(readWorkflow("ci")).jobs

  it("check以外のジョブは、checkが通った後に始める", () => {
    expect(check).toBeDefined()
    expect(
      Object.entries({ prerelease, ...others })
        .filter(([, job]) => !waitsForCheck(job))
        .map(([name]) => name),
      "lintや型検査で落ちるコミットに他のジョブの料金をかけないよう、needsにcheckを足します"
    ).toStrictEqual([])
  })

  it("prereleaseは、mainへのpushで動く他の全てのジョブを待つ", () => {
    const onPush = Object.entries(others)
      .filter(([, job]) => runsOnPushToMain(job))
      .map(([name]) => name)

    expect(
      prerelease?.needs?.toSorted(),
      "検査を全部通ったものだけをプレリリースに出すよう、prereleaseのneedsを、mainへのpushで動く他のジョブと同じにします"
    ).toStrictEqual(["check", ...onPush].toSorted())
  })

  it.each(["ci", "security"])("%sのワークフローは、全てのプルリクエストで動かす", (name) => {
    expect(
      decodeWorkflow(readWorkflow(name)).on,
      "pull_requestをpathsやbranchesで絞ると、マージの条件のチェックが報告されず、プルリクエストが待ち続けます。絞り込みを消し、動かさないジョブはジョブのifで飛ばします(飛ばしたジョブは成功と同じに扱われます)"
    ).toMatchObject({ pull_request: null })
  })

  it("成果物は14日以内に消す", () => {
    const kept = allJobs.flatMap(({ at, job }) => retentionDays(job).map((days) => ({ at, days })))

    expect(kept.length).toBeGreaterThan(0)
    expect(
      kept.filter(({ days }) => days > 14),
      "省いた時の既定の90日では、GitHub Proの保存容量(1GB)を超えます。upload-artifactのwithに、14以下のretention-daysを書きます"
    ).toStrictEqual([])
  })

  it("ミューテーションテストは、ジョブの時間切れより十分前に区切りよく終える", () => {
    const { budget, timeout } = mutationSeconds(decodeWorkflow(readWorkflow("mutation")).jobs["mutation"])

    expect(
      budget,
      "ジョブが時間切れになると、それまでの判定もジョブの概要も残りません。time-budget(秒)を、timeout-minutesの0.8倍以下にします"
    ).toBeLessThanOrEqual(timeout * 0.8)
  })
})
