import { randomBytes } from "node:crypto"
import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, resolve as resolvePath } from "node:path"
import { Effect, Layer } from "effect"
import { FileAccessFailed } from "../../services/errors.ts"
import { accessFile } from "../../services/file-access.ts"
import { Entropy, FileStore, InputFiles, type EntryType } from "../../services/ports.ts"
import { inputFiles } from "./input-files.ts"
import { isMissing, pathExists, realPathInside } from "./real-path.ts"
import { replaceFile } from "./replace-file.ts"

const typeOf = (entry: { isFile: () => boolean; isDirectory: () => boolean }): EntryType =>
  entry.isFile() ? "file" : entry.isDirectory() ? "directory" : "other"

const createTurns = (): ((key: string, run: () => Promise<void>) => Promise<void>) => {
  const tails = new Map<string, Promise<null>>()

  return (key, run) => {
    const turn = (tails.get(key) ?? Promise.resolve()).then(run)

    const tail = turn.then(
      () => null,
      () => null
    )

    tails.set(key, tail)
    void tail.finally(() => {
      if (tails.get(key) === tail) {
        tails.delete(key)
      }
    })

    return turn
  }
}

const OUTSIDE = "ワークスペースの外を指すリンクを通るパスです"

export const nodeFileStoreLayer = (root: string): Layer.Layer<FileStore | InputFiles | Entropy> => {
  const resolve = (path: string): string => resolvePath(root, path)
  const inTurn = createTurns()

  const attempt = <A>(path: string, run: (absolute: string) => Promise<A>): Effect.Effect<A, FileAccessFailed> =>
    accessFile(path, () => realPathInside(root, resolve(path))).pipe(
      Effect.filterOrFail(
        (inside) => inside !== undefined,
        () => new FileAccessFailed({ path, detail: OUTSIDE })
      ),
      Effect.andThen(accessFile(path, () => run(resolve(path))))
    )

  return Layer.mergeAll(
    Layer.succeed(FileStore, {
      locate: resolve,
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
      replace: (path, data) => attempt(path, (absolute) => inTurn(absolute, () => replaceFile(absolute, data))),
      remove: (path) => attempt(path, (absolute) => rm(absolute, { recursive: true, force: true })),
      trash: (path) => Effect.fail(new FileAccessFailed({ path, detail: "ごみ箱には移せません" }))
    }),
    Layer.succeed(InputFiles, inputFiles(root)),
    Layer.succeed(Entropy, { bytes: (count) => Effect.sync(() => [...randomBytes(count)]) })
  )
}
