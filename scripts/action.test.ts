import { spawnSync } from "node:child_process"
import { chmodSync, existsSync, readFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { Schema } from "effect"
import { beforeEach, describe, expect, it } from "vitest"
import { parse } from "yaml"
import { gitIn, outsideHook } from "./lint/shared/git.ts"
import { useTempDir } from "./lint/shared/temp-dir.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const Action = Schema.Struct({
  inputs: Schema.Record(Schema.String, Schema.Struct({ default: Schema.String })),
  runs: Schema.Struct({
    steps: Schema.Array(
      Schema.Struct({
        id: Schema.optional(Schema.String),
        run: Schema.optional(Schema.String),
        env: Schema.optional(Schema.Record(Schema.String, Schema.String))
      })
    )
  })
})

const { inputs, runs } = Schema.decodeUnknownSync(Action)(parse(readFileSync(resolve(REPO_ROOT, "action.yml"), "utf8")))

const review = runs.steps.find((step) => step.id === "review")

interface ReviewResult {
  readonly status: number | null
  readonly stdout: string
  readonly output: string
}

const EXPRESSION = /^\$\{\{ (\S+) \}\}$/u

const FAKE_COPILOT = `#!/usr/bin/env bash
printf '%s\\n' "$@" > "$RUNNER_TEMP/arguments"
for name in $CREATED; do : > ".review-history/$name.reviewdesk.sarif"; done
`

const dir = useTempDir("action-")

const git = (...args: ReadonlyArray<string>): string =>
  gitIn(join(dir.root(), "workspace"))("-c", "user.name=a", "-c", "user.email=a@example.com", "-c", "commit.gpgsign=false", ...args).trim()

const commit = (): string => {
  git("commit", "--quiet", "--allow-empty", "--message", "変更")

  return git("rev-parse", "HEAD")
}

interface Event {
  readonly name?: string
  readonly head?: string
  readonly created?: string
}

const runReview = ({ name = "pull_request", head = git("rev-parse", "HEAD"), created = "new" }: Event): ReviewResult => {
  const values = new Map([
    ["inputs.criteria", "review-criteria"],
    ["github.event.pull_request.base.sha", git("rev-parse", "main")],
    ["github.event.pull_request.head.sha", head]
  ])

  const host = outsideHook()

  const { status, stdout } = spawnSync("bash", ["--noprofile", "--norc", "-eo", "pipefail", "-c", review?.run ?? ""], {
    cwd: join(dir.root(), "workspace"),
    encoding: "utf8",
    env: {
      ...host,
      ...Object.fromEntries(
        Object.entries(review?.env ?? {}).map(([key, expression]) => [key, values.get(EXPRESSION.exec(expression)?.[1] ?? "") ?? ""])
      ),
      PATH: [join(dir.root(), "bin"), host["PATH"]].join(delimiter),
      CREATED: created,
      GITHUB_ACTION_PATH: REPO_ROOT,
      GITHUB_EVENT_NAME: name,
      GITHUB_OUTPUT: join(dir.root(), "output"),
      RUNNER_TEMP: dir.root()
    }
  })

  return { status, stdout, output: readFileSync(join(dir.root(), "output"), "utf8") }
}

const argumentsAfter = (option: string): ReadonlyArray<string> => {
  const given = readFileSync(join(dir.root(), "arguments"), "utf8").split("\n")

  return given.filter((_, at) => given[at - 1] === option)
}

const SKILL_FOLDERS = ["skills/swarm-review", "skills/reviewdesk-record"].map((folder) => join(REPO_ROOT, folder))

describe.skipIf(process.platform === "win32")("action.ymlのレビュー", () => {
  beforeEach(() => {
    chmodSync(dir.write("bin/copilot", FAKE_COPILOT), 0o755)
    dir.write("output")
    dir.write("workspace/.review-history/old.reviewdesk.sarif")
    git("init", "--quiet", "--initial-branch", "main")
    commit()
    git("switch", "--quiet", "--create", "topic")
    commit()
  })

  it("増えた結果ファイルを、出力result-fileにする", () => {
    expect(runReview({})).toMatchObject({ status: 0, output: "result-file=.review-history/new.reviewdesk.sarif\n" })
    expect(existsSync(join(dir.root(), "reviewdesk/new.reviewdesk.sarif"))).toBe(true)
  })

  it.each(["", "one two"])("増えた結果ファイルが1つでなければ(%j)、失敗にする", (created) => {
    const { status, stdout, output } = runReview({ created })

    expect(stdout).toContain("::error::結果ファイルが1つできていません")
    expect({ status, output }).toStrictEqual({ status: 1, output: "" })
  })

  it("エージェントに、レビューと保存の両方のスキルを読ませ、git pushを拒む", () => {
    runReview({})
    const [prompt = ""] = argumentsAfter("-p")

    expect(
      SKILL_FOLDERS.filter((folder) => !prompt.includes(`${folder}/SKILL.md`)),
      "copilotの-pでは、/swarm-reviewと書いてもスキルが呼ばれず、結果を保存するreviewdesk-recordが無ければレビューも始まりません。プロンプトに両方のSKILL.mdの絶対パスを書き、読ませます"
    ).toStrictEqual([])
    expect(
      argumentsAfter("--add-dir"),
      "エージェントは、ワークスペースの外では、--add-dirで渡したフォルダしか読めません。両方のスキルのフォルダを、1つずつ渡します"
    ).toStrictEqual(SKILL_FOLDERS)
    expect(
      prompt,
      "スキルを読めないエージェントが、結果ファイルを手で作ったことがあります。後の検査は、ファイルが1つ増えたかだけを見て、中身を見ません。プロンプトで、手で作らずに止まるように伝えます"
    ).toContain("結果ファイルを手で作らずに")
    expect(
      prompt,
      "ツールの名前を伝えないと、サブエージェントを使わずに、1観点ずつ自分でレビューした実行がありました。プロンプトに、taskツールでサブエージェントを起動できることを残します"
    ).toContain("taskツールでサブエージェントを起動できます")
    expect(
      argumentsAfter("--deny-tool"),
      "エージェントはプルリクエストの中身を読み、他のツールを確認なしで使います。copilotの引数に--deny-toolを付け、git pushを拒みます"
    ).toStrictEqual(["shell(git push)"])
  })

  it.each(["issue_comment", "pull_request_target", "workflow_dispatch", "workflow_run"])(
    "%sでは、エージェントを動かさずに止まる",
    (name) => {
      const { status, stdout } = runReview({ name })

      expect(stdout).toContain("ワークフローのonをpull_requestに変えてください")
      expect(status).toBe(1)
      expect(existsSync(join(dir.root(), "arguments"))).toBe(false)
    }
  )

  it("プルリクエストの先頭ではないコミット(既定のマージコミットなど)なら、refの直し方を示して止まる", () => {
    const head = git("rev-parse", "HEAD")
    commit()
    const { status, stdout } = runReview({ head })

    expect(stdout).toContain("actions/checkoutのrefに、式github.event.pull_request.head.shaを指定してください")
    expect(status).toBe(1)
    expect(existsSync(join(dir.root(), "arguments"))).toBe(false)
  })
})

const documentedDefault = (value: string): string => (value === "" ? "空" : `\`${EXPRESSION.exec(value)?.[1] ?? value}\``)

const documentedInputs = (): ReadonlyArray<ReadonlyArray<string>> =>
  [...readFileSync(resolve(REPO_ROOT, "README.md"), "utf8").matchAll(/^\| `([a-z-]+)` +\| (`\S+`|空).*\|$/gmu)].map(([, ...cells]) => cells)

describe("action.ymlの投稿", () => {
  it("差分で追加か変更をした行の指摘だけを投稿する", () => {
    expect(
      runs.steps.flatMap(({ run = "" }) => Array.from(run.matchAll(/^reviewdog .*-filter-mode=(\S+)/gu), ([, mode]) => mode)),
      "saveは、差分で追加か変更をした行にだけ指摘を付けられます。-filter-modeをaddedから変えると、コメントと結果ファイルの指摘が食い違います"
    ).toStrictEqual(["added"])
  })
})

describe("action.ymlの入力", () => {
  it.each([
    ["copilot-version", /^\d+\.\d+\.\d+$/u],
    ["reviewdog-version", /^v\d+\.\d+\.\d+$/u]
  ])("%sの既定は、完全なバージョンにする", (name, exact) => {
    expect(
      inputs[name]?.default,
      "latestや範囲では、確かめていない版が、書き込みの権限を持つジョブに入ります。公開から7日以上経った版を、x.y.zまで書きます"
    ).toMatch(exact)
  })

  it("READMEの入力の表は、名前と既定がaction.ymlと同じ", () => {
    expect(
      documentedInputs(),
      "README.mdの入力の表を、action.ymlのinputsに合わせます。既定が空文字なら「空(空の時の意味)」と書きます"
    ).toStrictEqual(Object.entries(inputs).map(([name, { default: value }]) => [name, documentedDefault(value)]))
  })
})
