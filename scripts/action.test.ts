import { spawnSync } from "node:child_process"
import { chmodSync, readFileSync } from "node:fs"
import { delimiter, join, resolve } from "node:path"
import { Schema } from "effect"
import { beforeEach, describe, expect, it } from "vitest"
import { parse } from "yaml"
import { useTempDir } from "./lint/shared/temp-dir.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const Action = Schema.Struct({
  inputs: Schema.Record(Schema.String, Schema.Struct({ default: Schema.optional(Schema.Unknown) })),
  runs: Schema.Struct({
    steps: Schema.Array(Schema.Struct({ id: Schema.optional(Schema.String), run: Schema.optional(Schema.String) }))
  })
})

const { inputs, runs } = Schema.decodeUnknownSync(Action)(parse(readFileSync(resolve(REPO_ROOT, "action.yml"), "utf8")))

const callsCopilot = ({ run = "" }: { readonly run?: string | undefined }): boolean => /^\s*copilot\b/mu.test(run)

const reviewScript = runs.steps.find(({ id }) => id === "review")?.run ?? ""

const FAKE_GIT = "#!/bin/sh\necho 1111111\n"

const FAKE_COPILOT = `#!/bin/sh
echo copilot >> "$RUNNER_TEMP/calls"
printf '%s\\0' "$@" > "$RUNNER_TEMP/arguments"
for name in $CREATED; do : > ".review-history/$name.reviewdesk.sarif"; done
`

const SKILL_FOLDERS = ["swarm-review", "reviewdesk-record"].map((name) => join(REPO_ROOT, "skills", name))

const dir = useTempDir("action-")

const runReview = (created: string) => {
  const { status, stdout } = spawnSync("bash", ["-e", "-o", "pipefail", "-c", reviewScript], {
    cwd: join(dir.root(), "workspace"),
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: {
      PATH: `${join(dir.root(), "bin")}${delimiter}${process.env["PATH"] ?? ""}`,
      BASE: "main",
      CRITERIA: "review-criteria",
      CREATED: created,
      GITHUB_ACTION_PATH: REPO_ROOT,
      GITHUB_OUTPUT: join(dir.root(), "output"),
      MAX_AI_CREDITS: "1",
      MODEL: "model",
      RUNNER_TEMP: dir.root()
    }
  })

  return { status, stdout, output: readFileSync(join(dir.root(), "output"), "utf8") }
}

const valuesOf = (option: string): ReadonlyArray<string> => {
  const given = readFileSync(join(dir.root(), "arguments"), "utf8").split("\0")

  return given.filter((_, at) => given[at - 1] === option)
}

describe.runIf(process.platform !== "win32")("action.ymlのレビュー", () => {
  beforeEach(() => {
    chmodSync(dir.write("bin/git", FAKE_GIT), 0o755)
    chmodSync(dir.write("bin/copilot", FAKE_COPILOT), 0o755)
    dir.write("output")
    dir.write("workspace/.review-history/old.reviewdesk.sarif")
  })

  it("レビューと保存のスキルを両方読ませ、読めない時に結果ファイルを手で作らせない", () => {
    runReview("new")
    const [prompt = ""] = valuesOf("-p")

    expect(
      SKILL_FOLDERS.filter((folder) => !prompt.includes(`${folder}/SKILL.md`)),
      "copilotの-pでは、/swarm-reviewと書いてもスキルとして展開されない。プロンプトに、両方のSKILL.mdの絶対パスを書く"
    ).toStrictEqual([])
    expect(valuesOf("--add-dir"), "エージェントが読めるよう、両方のスキルのフォルダを--add-dirで渡す").toStrictEqual(
      expect.arrayContaining(SKILL_FOLDERS)
    )
    expect(
      prompt,
      "スキルを読めないエージェントが、結果ファイルを手で作ったことがある。手で作らずに止まるよう、プロンプトで伝える"
    ).toContain("結果ファイルを手で作らずに")
  })

  it("サブエージェントを起動できることを伝える", () => {
    runReview("new")

    expect(valuesOf("-p").join(""), "伝えないと、サブエージェントを使わずに1観点ずつ自分でレビューした実行があった").toContain(
      "taskツールでサブエージェントを起動できます"
    )
  })

  it("エージェントを動かすのはレビューの1回だけで、git pushを拒む", () => {
    runReview("new")

    expect(
      [runs.steps.filter((step) => callsCopilot(step)).map(({ id }) => id), readFileSync(join(dir.root(), "calls"), "utf8")],
      "このテストは、レビューのステップがcopilotを1回呼ぶ時の引数だけを確かめる。呼び出しを増やす時は、git pushを拒むことを、増やした分も確かめる"
    ).toStrictEqual([["review"], "copilot\n"])

    expect(
      valuesOf("--deny-tool"),
      "エージェントはプルリクエストの中身を読み、ツールを確認なしで使う。copilotの--deny-toolからgit pushを外さない"
    ).toContain("shell(git push)")
  })

  it("結果ファイルが1つ増えたら、そのパスを出力にする", () => {
    expect(runReview("new")).toMatchObject({ status: 0, output: "result-file=.review-history/new.reviewdesk.sarif\n" })
  })

  it.each(["", "one two"])("結果ファイルがちょうど1つ増えていなければ(%j)、失敗にする", (created) => {
    const { status, stdout, output } = runReview(created)

    expect(stdout).toContain("::error::結果ファイルが1つできていません")
    expect({ status, output }).toStrictEqual({ status: 1, output: "" })
  })
})

describe("action.ymlの入力", () => {
  it.each(["copilot-version", "reviewdog-version"])("%sの既定は、完全なバージョンで固定する", (name) => {
    expect(
      String(inputs[name]?.default),
      "latestや範囲を書くと、確かめていないバージョンが、書き込みの権限を持つジョブに入る。公開から7日以上経ったバージョンを書く"
    ).toMatch(/^v?\d+\.\d+\.\d+$/u)
  })
})
