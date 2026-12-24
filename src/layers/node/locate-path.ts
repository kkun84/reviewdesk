import { resolve } from "node:path"
import { Predicate } from "effect"
import { isWorkspacePath, normalizePath } from "../../core/paths.ts"
import type { CliOption, CliOptions } from "./cli-args.ts"
import { inputPath, workspacePath } from "./cli-paths.ts"
import { realPathInside } from "./real-path.ts"

type WrittenPath = (cwd: string, path: string) => string

export const locatePath = async (cwd: string, path: string, written: WrittenPath): Promise<string> => {
  const inside = workspacePath(cwd, path)

  if (isWorkspacePath(inside)) return inside

  const real = await realPathInside(cwd, resolve(cwd, path)).catch(() => null)

  return Predicate.isString(real) ? normalizePath(real) : written(cwd, path)
}

const PATH_OPTIONS: Partial<Readonly<Record<CliOption, WrittenPath>>> = {
  target: workspacePath,
  history: workspacePath,
  result: workspacePath,
  diff: inputPath,
  changes: inputPath,
  "before-dir": inputPath,
  "after-dir": inputPath,
  findings: inputPath,
  "unfinished-criterion": inputPath
}

export const locateOptions = async (options: CliOptions, cwd: string): Promise<CliOptions> => {
  const located = await Promise.all(
    [...options].map(async ([option, values]) => {
      const written = PATH_OPTIONS[option]

      return [option, written === undefined ? values : await Promise.all(values.map((value) => locatePath(cwd, value, written)))] as const
    })
  )

  return new Map(located)
}
