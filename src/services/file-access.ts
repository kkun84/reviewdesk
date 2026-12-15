import { Effect } from "effect"
import { isWorkspacePath } from "../core/paths.ts"
import { FileAccessFailed } from "./errors.ts"

export const accessFile = <A>(
  path: string,
  run: () => PromiseLike<A>,
  allowed: (path: string) => boolean = isWorkspacePath
): Effect.Effect<A, FileAccessFailed> =>
  allowed(path)
    ? Effect.tryPromise({ try: () => Promise.resolve(run()), catch: (error) => new FileAccessFailed({ path, detail: String(error) }) })
    : Effect.fail(new FileAccessFailed({ path, detail: "ワークスペースの中を指す相対パスではありません" }))
