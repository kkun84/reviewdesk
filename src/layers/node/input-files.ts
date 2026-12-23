import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { Effect } from "effect"
import { isAbsolutePath, isWorkspacePath } from "../../core/paths.ts"
import type { FileAccessFailed } from "../../services/errors.ts"
import { accessFile } from "../../services/file-access.ts"
import type { InputFiles } from "../../services/ports.ts"
import { inputPath } from "./cli-paths.ts"
import { locatePath } from "./locate-path.ts"
import { pathExists } from "./real-path.ts"

const isReadable = (path: string): boolean => isWorkspacePath(path) || isAbsolutePath(path)

export const inputFiles = (root: string): typeof InputFiles.Service => {
  const access = <A>(path: string, run: (absolute: string) => Promise<A>): Effect.Effect<A, FileAccessFailed> =>
    accessFile(path, () => run(resolve(root, path)), isReadable)

  return {
    identify: (path) => Effect.promise(() => locatePath(root, path, inputPath)),
    read: (path) => access(path, (absolute) => readFile(absolute)),
    exists: (path) => access(path, pathExists)
  }
}
