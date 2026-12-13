import type { ReviewRun } from "../../../core/review-run.ts"
import type { RunEntry } from "../../../services/history.ts"
import type { FolderRef } from "../workspace.ts"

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

  entry(folder: string, file: string): RunEntry | undefined {
    return this.groups.find((group) => group.folder.key === folder)?.runs.find((candidate) => candidate.file === file)
  }

  run(folder: string, file: string): ReviewRun | undefined {
    const entry = this.entry(folder, file)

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
