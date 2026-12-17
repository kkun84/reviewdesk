import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Effect } from "effect"
import type { FileStore } from "../../services/ports.ts"
import { nodeFileStoreLayer } from "./file-store.ts"

export const inTemporaryStore = async <A, E>(effect: Effect.Effect<A, E, FileStore>): Promise<A> => {
  const root = await mkdtemp(join(tmpdir(), "swarm-review-store-"))

  try {
    return await Effect.runPromise(effect.pipe(Effect.provide(nodeFileStoreLayer(root))))
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}
