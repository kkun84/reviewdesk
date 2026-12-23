import nodePath, { type PlatformPath } from "node:path"
import { isAbsolutePath, normalizePath } from "../../core/paths.ts"

type PathRules = Pick<PlatformPath, "relative" | "resolve">

export const workspacePath = (cwd: string, path: string, rules: PathRules = nodePath): string =>
  normalizePath(rules.relative(cwd, rules.resolve(cwd, path)))

export const inputPath = (cwd: string, path: string, rules: PathRules = nodePath): string => {
  const inside = workspacePath(cwd, path, rules)

  return inside.split("/")[0] === ".." || isAbsolutePath(inside) ? normalizePath(rules.resolve(cwd, path)) : inside
}
