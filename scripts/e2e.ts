import { spawnSync } from "node:child_process"

const VIRTUAL_SCREEN = ["xvfb-run", "-a", "-s", "-screen 0 1280x1024x24"]

const [command = "playwright", ...args] = [
  ...(process.platform === "linux" ? VIRTUAL_SCREEN : []),
  "playwright",
  "test",
  ...process.argv.slice(2)
]

const { error, status } = spawnSync(command, args, { stdio: "inherit", shell: process.platform === "win32" })

if (error !== undefined) {
  process.stderr.write(
    `${command}を動かせません(${error.message})。LinuxのE2Eは nix develop .#e2e --command pnpm test:e2e で動かしてください\n`
  )
}

process.exitCode = status ?? 1
