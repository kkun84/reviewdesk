import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { text as readText } from "node:stream/consumers"
import { assert } from "vitest"
import { nodeScript, portScripts, writeScripts } from "../skill-scripts.ts"
import { availableRuntimes, type Outcome } from "./drivers.ts"
import { FINDING, RESULT } from "./large-result.ts"

interface Call {
  readonly message: string
  readonly cwd: string
  readonly result?: string | undefined
  readonly env?: NodeJS.ProcessEnv
}

export type Start = (scripts: string, call: Call) => ChildProcess

const argvOf = ({ message, result = RESULT }: Call): ReadonlyArray<string> => [
  "reply",
  "--result",
  result,
  "--finding",
  FINDING,
  "--author",
  "agent",
  "--message",
  message
]

const start = (command: string, args: ReadonlyArray<string>, { cwd, env = process.env }: Call): ChildProcess =>
  spawn(command, [...args], { cwd, env, stdio: ["ignore", "pipe", "inherit"] })

export const startNode: Start = (scripts, call) => start(process.execPath, [join(scripts, "node", "reviewdesk.mjs"), ...argvOf(call)], call)

export const implementations = async (): Promise<ReadonlyArray<readonly [name: string, start: Start]>> => [
  ["node", startNode],
  ...(await availableRuntimes()).map(({ name, command, script, argsFor }) => {
    const run: Start = (scripts, call) => start(command, argsFor(join(scripts, "ports", script), argvOf(call)), call)

    return [name, run] as const
  })
]

export const outcomeOf = async (child: ChildProcess): Promise<Outcome> => {
  assert(child.stdout !== null)
  const [stdout] = await Promise.all([readText(child.stdout), once(child, "close")])

  return { exitCode: child.exitCode ?? -1, stdout }
}

const LINK = "link.reviewdesk.sarif"

const shortNameOf = async (cwd: string): Promise<string> => {
  const command = `for %I in ("${RESULT}") do @echo %~snxI`
  const child = spawn("cmd.exe", ["/d", "/c", command], { cwd, windowsVerbatimArguments: true, stdio: ["ignore", "pipe", "inherit"] })
  const { stdout } = await outcomeOf(child)

  return stdout.trim()
}

export const otherNames = async (cwd: string): Promise<ReadonlyArray<string>> => {
  if (process.platform === "win32") return [await shortNameOf(cwd), RESULT.toUpperCase()]

  await symlink(RESULT, join(cwd, LINK))

  return [LINK]
}

export const writeReplyScripts = async (folder: string, edit: (contents: string) => string): Promise<void> => {
  const script = await nodeScript()
  const ports = await portScripts()
  await writeScripts(join(folder, "node"), [{ name: script.name, contents: edit(script.contents) }])
  await writeScripts(
    join(folder, "ports"),
    ports.map(({ name, contents }) => ({ name, contents: edit(contents) }))
  )
}
