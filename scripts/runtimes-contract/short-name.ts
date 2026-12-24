import { spawn } from "node:child_process"
import { once } from "node:events"
import { text as readText } from "node:stream/consumers"

export const shortNameOf = async (cwd: string, name: string): Promise<string> => {
  if (process.platform !== "win32") return name

  const command = `for %I in ("${name}") do @echo %~snxI`
  const child = spawn("cmd.exe", ["/d", "/c", command], { cwd, windowsVerbatimArguments: true, stdio: ["ignore", "pipe", "inherit"] })
  const [stdout] = await Promise.all([readText(child.stdout), once(child, "close")])

  return stdout.trim()
}
