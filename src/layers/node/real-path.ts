import { readlink, realpath, stat } from "node:fs/promises"
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path"
import { Schema } from "effect"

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
