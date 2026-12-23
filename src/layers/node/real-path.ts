import { readlink, realpath, stat } from "node:fs/promises"
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path"
import { Effect, Schema } from "effect"
import { FileAccessFailed } from "../../services/errors.ts"
import { accessFile } from "../../services/file-access.ts"

export const isMissing = Schema.is(Schema.Struct({ code: Schema.Literal("ENOENT") }))

export const pathExists = (absolute: string): Promise<boolean> =>
  stat(absolute).then(
    () => true,
    (cause: unknown) => {
      if (isMissing(cause)) {
        return false
      }

      throw cause
    }
  )

const realPath = async (path: string): Promise<string> => {
  try {
    return await realpath(path)
  } catch (error) {
    const parent = dirname(path)

    if (!isMissing(error) || parent === path) {
      throw error
    }

    const folder = await realPath(parent)

    const target = await readlink(path).catch(() => null)

    return target === null ? resolve(folder, basename(path)) : realPath(resolve(folder, target))
  }
}

export const realPathInside = async (folder: string, path: string): Promise<string | undefined> => {
  const [from, to] = await Promise.all([realPath(folder), realPath(path)])
  const inside = relative(from, to)

  return inside.split(sep)[0] === ".." || isAbsolute(inside) ? undefined : inside
}

const OUTSIDE = "ワークスペースの外を指すリンクを通るパスです"

export const insidePath = (root: string, path: string): Effect.Effect<string, FileAccessFailed> =>
  accessFile(path, () => realPathInside(root, resolve(root, path))).pipe(
    Effect.filterOrFail(
      (inside) => inside !== undefined,
      () => new FileAccessFailed({ path, detail: OUTSIDE })
    )
  )

export const accessInside = <A>(root: string, path: string, run: (absolute: string) => Promise<A>): Effect.Effect<A, FileAccessFailed> =>
  insidePath(root, path).pipe(Effect.andThen(accessFile(path, () => run(resolve(root, path)))))
