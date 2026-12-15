import { Effect } from "effect"
import type { ReviewRun } from "../../../core/review-run.ts"
import type { FileAccessFailed, NoWorkspaceFolder } from "../../../services/errors.ts"
import { listRuns, type RunEntry } from "../../../services/history.ts"
import { folderLayer, folderRef, sourceOf, workspaceFolders, type FolderRef } from "../workspace.ts"

export interface FolderRuns {
  readonly folder: FolderRef
  readonly runs: ReadonlyArray<RunEntry>
}

interface Subscription {
  readonly dispose: () => void
}

export class RunCache {
  private groups: ReadonlyArray<FolderRuns> = []
  private readonly history = new Map<string, RunEntry>()
  private readonly opened = new Map<string, RunEntry>()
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

    const next = new Map<string, RunEntry>()

    for (const group of groups) {
      for (const entry of group.runs) {
        const source = sourceOf(group.folder.key, entry.file)
        next.set(source, entry)

        if (this.opened.has(source)) this.opened.set(source, entry)
      }
    }

    for (const previous of this.history.keys()) {
      if (!next.has(previous)) this.opened.delete(previous)
    }

    this.groups = groups
    this.history.clear()

    for (const [source, entry] of next) this.history.set(source, entry)

    this.notify()
  }

  put(source: string, entry: RunEntry): void {
    this.opened.set(source, entry)
    this.notify()
  }

  entry(source: string): RunEntry | undefined {
    return this.opened.get(source) ?? this.history.get(source)
  }

  run(source: string): ReviewRun | undefined {
    const entry = this.entry(source)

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

  private notify(): void {
    for (const listener of this.listeners) listener()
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
