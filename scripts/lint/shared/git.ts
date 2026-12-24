import { execFileSync } from "node:child_process"

type Git = (...args: ReadonlyArray<string>) => string

export const outsideHook = (): NodeJS.ProcessEnv =>
  Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("GIT_")))

export const gitIn =
  (root: string): Git =>
  (...args) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", env: outsideHook(), stdio: ["ignore", "pipe", "pipe"] })
