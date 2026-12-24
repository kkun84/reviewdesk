import { randomBytes } from "node:crypto"
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname } from "node:path"
import { Effect, Layer } from "effect"
import { FileAccessFailed } from "../../services/errors.ts"
import { Entropy, FileStore, InputFiles, type EntryType } from "../../services/ports.ts"
import { inputFiles } from "./input-files.ts"
import { accessInside, isMissing, pathExists } from "./real-path.ts"
import { replaceFile } from "./replace-file.ts"

const typeOf = (entry: { isFile: () => boolean; isDirectory: () => boolean }): EntryType =>
  entry.isFile() ? "file" : entry.isDirectory() ? "directory" : "other"

export const nodeFileStoreLayer = (root: string): Layer.Layer<FileStore | InputFiles | Entropy> => {
  const attempt = <A>(path: string, run: (absolute: string) => Promise<A>): Effect.Effect<A, FileAccessFailed> =>
    accessInside(root, path, run)

  return Layer.mergeAll(
    Layer.succeed(FileStore, {
      read: (path) => attempt(path, (absolute) => readFile(absolute)),
      write: (path, data) =>
        attempt(path, async (absolute) => {
          await mkdir(dirname(absolute), { recursive: true })
          await writeFile(absolute, data)
        }),
      list: (path) =>
        attempt(path, async (absolute) => {
          try {
            const entries = await readdir(absolute, { withFileTypes: true })

            return entries.map((entry) => ({ name: entry.name, type: typeOf(entry) }))
          } catch (error) {
            if (isMissing(error)) {
              return []
            }

            throw error
          }
        }),
      exists: (path) => attempt(path, pathExists),
      isDirectory: (path) => attempt(path, async (absolute) => (await stat(absolute)).isDirectory()),
      makeDirectory: (path) =>
        attempt(path, async (absolute) => {
          await mkdir(absolute, { recursive: true })
        }),
      replace: (path, data) => attempt(path, (absolute) => replaceFile(absolute, data)),
      remove: (path) => attempt(path, (absolute) => rm(absolute, { recursive: true, force: true })),
      trash: (path) => Effect.fail(new FileAccessFailed({ path, detail: "ごみ箱には移せません" }))
    }),
    Layer.succeed(InputFiles, inputFiles(root)),
    Layer.succeed(Entropy, { bytes: (count) => Effect.sync(() => [...randomBytes(count)]) })
  )
}
