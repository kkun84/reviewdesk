import { spawn, type ChildProcess } from "node:child_process"
import { once } from "node:events"
import { join } from "node:path"
import { text as readText } from "node:stream/consumers"
import { assert } from "vitest"
import { nodeScript, portScripts, writeScripts } from "../skill-scripts.ts"
import { availableRuntimes, type Outcome } from "./drivers.ts"
import { FINDING, RESULT } from "./large-result.ts"

export type Start = (scripts: string, message: string, cwd: string, env?: NodeJS.ProcessEnv) => ChildProcess

const argvOf = (message: string): ReadonlyArray<string> => [
  "reply",
  "--result",
  RESULT,
  "--finding",
  FINDING,
  "--author",
  "agent",
  "--message",
  message
]

const start = (command: string, args: ReadonlyArray<string>, cwd: string, env = process.env): ChildProcess =>
  spawn(command, [...args], { cwd, env, stdio: ["ignore", "pipe", "inherit"] })

export const startNode: Start = (scripts, message, cwd, env) =>
  start(process.execPath, [join(scripts, "node", "reviewdesk.mjs"), ...argvOf(message)], cwd, env)

export const implementations = async (): Promise<ReadonlyArray<readonly [name: string, start: Start]>> => [
  ["node", startNode],
  ...(await availableRuntimes()).map(({ name, command, script, argsFor }) => {
    const run: Start = (scripts, message, cwd, env) => start(command, argsFor(join(scripts, "ports", script), argvOf(message)), cwd, env)

    return [name, run] as const
  })
]

export const outcomeOf = async (child: ChildProcess): Promise<Outcome> => {
  assert(child.stdout !== null)
  const [stdout] = await Promise.all([readText(child.stdout), once(child, "close")])

  return { exitCode: child.exitCode ?? -1, stdout }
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
