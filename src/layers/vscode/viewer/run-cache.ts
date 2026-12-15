import { Effect } from "effect"
import type { ReviewRun } from "../../../core/review-run.ts"
import type { FileAccessFailed, NoWorkspaceFolder } from "../../../services/errors.ts"
import { listRuns, type RunEntry } from "../../../services/history.ts"
import { folderLayer, folderRef, workspaceFolders, type FolderRef } from "../workspace.ts"

export interface FolderRuns {
  readonly folder: FolderRef
  readonly runs: ReadonlyArray<RunEntry>
}

interface Subscription {
  readonly dispose: () => void
}

export class RunCache {
  private groups: ReadonlyArray<FolderRuns> = []
  private generation = 0
  private readonly listeners = new Set<() => void>()

  get all(): ReadonlyArray<FolderRuns> {
    return this.groups
  }

  begin(): number {
    this.generation += 1

    return this.generation
  }

  set(generation: number, groups: ReadonlyArray<FolderRuns>): void {
    if (generation !== this.generation) {
      return
    }

    this.groups = groups

    for (const listener of this.listeners) listener()
  }

  runs(folder: string): ReadonlyArray<RunEntry> {
    return this.groups.find((group) => group.folder.key === folder)?.runs ?? []
  }

  entry(folder: string, id: string): RunEntry | undefined {
    return this.runs(folder).find((candidate) => candidate.id === id)
  }

  run(folder: string, id: string): ReviewRun | undefined {
    const entry = this.entry(folder, id)

    return entry?.status === "complete" ? entry.run : undefined
  }

  onDidChange(listener: () => void): Subscription {
    this.listeners.add(listener)

    return {
      dispose: () => {
        this.listeners.delete(listener)
      }
    }
  }
}

export const loadRuns = (cache: RunCache): Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder> =>
  Effect.gen(function* () {
    const generation = cache.begin()

    const groups = yield* Effect.forEach(workspaceFolders(), (folder) =>
      listRuns().pipe(
        Effect.provide(folderLayer(folder)),
        Effect.map((runs) => ({ folder: folderRef(folder), runs }))
      )
    )

    cache.set(generation, groups)
  })
