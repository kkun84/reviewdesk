import { Effect } from "effect"
import { isSafeRelativePath, isWithin, joinPath } from "../core/paths.ts"
import type { Target } from "../core/review-run.ts"
import type { FileAccessFailed, NoWorkspaceFolder } from "./errors.ts"
import { FileStore } from "./ports.ts"

const SKIPPED_FOLDERS: ReadonlySet<string> = new Set([".git", ".svn", ".hg", "node_modules"])

export const walk = Effect.fn("walk")(function* (folder: string) {
  const store = yield* FileStore

  const visit = (relative: string): Effect.Effect<ReadonlyArray<string>, FileAccessFailed | NoWorkspaceFolder> =>
    Effect.gen(function* () {
      const entries = yield* store.list(joinPath(folder, relative))

      const nested = yield* Effect.forEach(entries, (entry): Effect.Effect<ReadonlyArray<string>, FileAccessFailed | NoWorkspaceFolder> => {
        const path = joinPath(relative, entry.name)

        if (entry.type === "directory") {
          return SKIPPED_FOLDERS.has(entry.name) ? Effect.succeed([]) : visit(path)
        }

        return Effect.succeed(entry.type === "file" && !entry.name.includes("\\") ? [path] : [])
      })

      return nested.flat()
    })

  return (yield* visit("")).toSorted()
})

export const reviewedFiles = Effect.fn("reviewedFiles")(function* (targets: ReadonlyArray<Target>, historyFolder: string) {
  const found = yield* Effect.forEach(targets, (target) =>
    target.directory
      ? Effect.map(walk(target.path), (paths) => paths.map((path) => joinPath(target.path, path)))
      : Effect.succeed([target.path])
  )

  return found.flat().filter((path) => isSafeRelativePath(path) && !isWithin(path, historyFolder))
})
