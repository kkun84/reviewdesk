import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { Effect } from "effect"
import { isAbsolutePath, isWorkspacePath, normalizePath } from "../../core/paths.ts"
import type { FileAccessFailed } from "../../services/errors.ts"
import { accessFile } from "../../services/file-access.ts"
import type { InputFiles } from "../../services/ports.ts"
import { inputPath } from "./cli-paths.ts"
import { pathExists, realPathInside } from "./real-path.ts"

const isReadable = (path: string): boolean => isWorkspacePath(path) || isAbsolutePath(path)

export const inputFiles = (root: string): typeof InputFiles.Service => {
  const access = <A>(path: string, run: (absolute: string) => Promise<A>): Effect.Effect<A, FileAccessFailed> =>
    accessFile(path, () => run(resolve(root, path)), isReadable)

  const identify = (path: string): Effect.Effect<string> => {
    const written = inputPath(root, path)

    if (!isAbsolutePath(written)) return Effect.succeed(written)

    return access(written, (absolute) => realPathInside(root, absolute)).pipe(
      Effect.map((inside) => (inside === undefined ? written : normalizePath(inside))),
      Effect.catchTag("FileAccessFailed", () => Effect.succeed(written))
    )
  }

  return {
    identify,
    read: (path) => access(path, (absolute) => readFile(absolute)),
    exists: (path) => access(path, pathExists)
  }
}
