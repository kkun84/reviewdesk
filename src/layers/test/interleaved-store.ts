import { Effect, Ref } from "effect"
import type { FileAccessFailed } from "../../services/errors.ts"
import { FileStore } from "../../services/ports.ts"

export const copyFile = Effect.fnUntraced(function* (from: string, to: string) {
  const files = yield* FileStore

  yield* files.replace(to, yield* files.read(from))
})

export const interleaveBeforeRead = (at: number, write: Effect.Effect<void, FileAccessFailed, FileStore>) =>
  Effect.provideServiceEffect(
    FileStore,
    Effect.gen(function* () {
      const files = yield* FileStore
      const reads = yield* Ref.make(0)

      return FileStore.of({
        ...files,
        read: Effect.fnUntraced(function* (path) {
          if ((yield* Ref.updateAndGet(reads, (count) => count + 1)) === at) {
            yield* Effect.provideService(write, FileStore, files)
          }

          return yield* files.read(path)
        })
      })
    })
  )
