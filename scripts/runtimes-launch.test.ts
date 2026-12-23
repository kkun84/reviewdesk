import { spawn } from "node:child_process"
import { once } from "node:events"
import { chmod, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { text as readText } from "node:stream/consumers"
import { afterAll, describe, expect, it } from "vitest"
import { availableRuntimes, isOnPath, type Outcome } from "./runtimes-contract/drivers.ts"
import { shortNameOf } from "./runtimes-contract/short-name.ts"
import { nodeScript, portScripts, writeScripts } from "./skill-scripts.ts"

const folder = await mkdtemp(join(tmpdir(), "reviewdesk 起動-"))

const PORTS_ONLY = join(folder, "ports")
const WITH_NODE = join(folder, "with node")
const WITH_STUB = join(folder, "stub")
const OLD_NODE = join(folder, "old-node")

const STUB = "process.stdout.write(`${JSON.stringify(process.argv.slice(2))}\\n`)\nprocess.exitCode = 7\n"

const ports = await portScripts()

await writeScripts(PORTS_ONLY, ports)

await writeScripts(WITH_NODE, [await nodeScript(), ...ports])

await writeScripts(WITH_STUB, [{ name: "reviewdesk.mjs", contents: STUB }, ...ports])

await writeScripts(OLD_NODE, [
  { name: "node", contents: "#!/bin/sh\nexit 1\n" },
  { name: "node.cmd", contents: "@exit /b 1\r\n" },
  { name: "f.json", contents: '{"findings": [{"file": "日本 語.txt", "startLine": 1, "message": "m"}]}' },
  { name: "日本 語.txt", contents: "一行\n" }
])

await chmod(join(OLD_NODE, "node"), 0o755)

const PATH = process.env["PATH"] ?? ""

const inheritedEnv = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => name.toUpperCase() !== "PATH" && (name !== "TZ" || process.platform !== "win32"))
)

interface Place {
  readonly path?: string
  readonly cwd?: string
}

type Launch = (scripts: string, argv: ReadonlyArray<string>, place?: Place) => Promise<Outcome>

const launch = async (command: string, args: ReadonlyArray<string>, { path = PATH, cwd = OLD_NODE }: Place = {}): Promise<Outcome> => {
  const child = spawn(command, [...args], { cwd, env: { ...inheritedEnv, PATH: path }, stdio: ["ignore", "pipe", "inherit"] })
  const [stdout] = await Promise.all([readText(child.stdout), once(child, "close")])

  return { exitCode: child.exitCode ?? -1, stdout: stdout.trimEnd() }
}

const node: Launch = (scripts, argv, place) => launch("node", [join(scripts, "reviewdesk.mjs"), ...argv], place)

const shell: Launch = (scripts, argv, place) => launch("sh", [join(scripts, "reviewdesk.sh"), ...argv], place)

const launchers: ReadonlyArray<readonly [string, Launch]> = [
  ...(await availableRuntimes()).map(({ name, command, script, argsFor }) => {
    const run: Launch = (scripts, argv, place) => launch(command, argsFor(join(scripts, script), argv), place)

    return [name, run] as const
  }),
  ...((await isOnPath("sh")) ? [["sh", shell] as const] : [])
]

const choosing = launchers.filter(([name]) => !name.startsWith("python"))

const MESSAGE = '{"引用"} \'x\' \\ \\\\" %PATH% $HOME `a`\n改行 🙂 \\'

const RESULT = /履歴\/(\d{8}-\d{6})-[0-9a-f]{4}\.reviewdesk\.sarif/u

const GUID = /"guid": "([^"]+)"/u

const saveAndReply = async (run: Launch, scripts: string) => {
  const saved = await run(scripts, [
    "save",
    "--target",
    ".",
    "--findings",
    "f.json",
    "--history",
    "履歴",
    "--start-time",
    "2026-12-13T20:35:03Z"
  ])

  const [resultFile = "", stamp] = RESULT.exec(saved.stdout) ?? []
  const listed = await run(scripts, ["findings", "--result", resultFile])
  const [, guid = ""] = GUID.exec(listed.stdout) ?? []
  const replyArgs = ["reply", "--result", resultFile, "--finding", guid, "--author", "a b", "--state", "completed"]
  const replied = await run(scripts, [...replyArgs, `--message=${MESSAGE}`])
  const empty = await run(scripts, ["reply", "--result", resultFile, "--finding", guid, "--author", "a", "--message", ""])

  const mask = (text: string) =>
    text
      .replaceAll(resultFile, "<result>")
      .replaceAll(guid, "<guid>")
      .replaceAll(/"(id|timeUtc)": "[^"]+"/gu, '"$1"')

  return { stamp, steps: [saved, listed, replied, empty].map(({ exitCode, stdout }) => ({ exitCode, stdout: mask(stdout) })) }
}

const expected = await saveAndReply(node, WITH_NODE)

const LONG_NAME = "long-named-folder"

const workspaces = [LONG_NAME, await writeScripts(join(folder, LONG_NAME), []).then(() => shortNameOf(folder, LONG_NAME))].map((name) =>
  join(folder, name)
)

const pairs = workspaces.flatMap((cwd) => workspaces.map((given) => ({ cwd, given })))

const routes: ReadonlyArray<readonly [name: string, run: Launch, scripts: string]> = [
  ["node", node, WITH_NODE],
  ...launchers.map(([name, run]) => [name, run, PORTS_ONLY] as const),
  ...choosing.map(([name, run]) => [`${name}から渡したnode`, run, WITH_NODE] as const)
]

const MISSING_ONLY = {
  exitCode: 1,
  stdout: JSON.stringify(
    { ok: false, error: "誤りがあります。直してから、もう一度同じコマンドを実行してください:\nmissing.json: 指摘ファイルがありません" },
    undefined,
    2
  )
}

afterAll(() => rm(folder, { recursive: true, force: true }))

describe("利用者と同じ起動のしかた", () => {
  it("Node.jsで、日本語と空白と記号の引数を渡して、保存、一覧、返信ができる", () => {
    expect(expected.steps.map(({ exitCode }) => exitCode)).toStrictEqual([0, 0, 0, 1])
    expect(expected.steps[2]?.stdout).toContain(JSON.stringify(MESSAGE))
  })

  it.each(launchers)("%sで、出力の文字と終了コードと実行IDの日時がNode.jsと同じ", { timeout: 60_000 }, async (_name, run) => {
    expect(await saveAndReply(run, PORTS_ONLY)).toStrictEqual(expected)
    expect(await saveAndReply(run, WITH_NODE)).toStrictEqual(expected)
  })

  it.each(choosing)(
    "%sは、nodeがあればreviewdesk.mjsに引数をそのまま渡し、終了コードをそのまま返す",
    { timeout: 60_000 },
    async (_name, run) => {
      const argv = ["reply", "", "a b", MESSAGE, "--x=--y", "-File", "日本語"]

      expect(await run(WITH_STUB, argv)).toStrictEqual({ exitCode: 7, stdout: JSON.stringify(argv) })
    }
  )

  it.runIf(new Set(workspaces).size > 1).each(routes)(
    "%sで、作業フォルダと引数の片方か両方が短い名前でも、ワークスペースの中のパスとして扱う",
    { timeout: 60_000 },
    async (_name, run, scripts) => {
      const launches = pairs.map(({ cwd, given }) =>
        run(scripts, ["validate", "--target", given, "--findings", join(given, "missing.json")], { cwd })
      )

      expect(await Promise.all(launches)).toStrictEqual(pairs.map(() => MISSING_ONLY))
    }
  )

  it.each(choosing)("%sは、nodeが古ければ自分の実装で動く", { timeout: 60_000 }, async (_name, run) => {
    const outcome = await run(WITH_STUB, ["validate", "--target", "."], { path: `${OLD_NODE}${delimiter}${PATH}` })

    expect(outcome).toStrictEqual({ exitCode: 0, stdout: '{\n  "ok": true,\n  "findings": 0\n}' })
  })
})
