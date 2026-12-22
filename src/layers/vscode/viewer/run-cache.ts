import * as vscode from "vscode"
import { Effect } from "effect"
import { resultId, type ReviewRun } from "../../../core/review-run.ts"
import type { FileAccessFailed, NoWorkspaceFolder } from "../../../services/errors.ts"
import { listRunFiles, loadRunEntry, sortRunEntries, type RunEntry } from "../../../services/history.ts"
import type { FileStore, Settings } from "../../../services/ports.ts"
import { resolveIn } from "../file-store.ts"
import { folderLayer, folderRef, sourceOf, workspaceFolders, type FolderRef } from "../workspace.ts"

export interface FolderRuns {
  readonly folder: FolderRef
  readonly runs: ReadonlyArray<RunEntry>
}

interface Subscription {
  readonly dispose: () => void
}

interface FileStamp {
  readonly mtime: number
  readonly size: number
}

export type ParsedRun = { readonly status: "complete"; readonly run: ReviewRun } | { readonly status: "invalid"; readonly reason: string }

interface CachedFile extends FileStamp {
  readonly parsed: ParsedRun
}

const MAX_CONCURRENCY = 16

export const toRunEntry = (id: string, file: string, parsed: ParsedRun): RunEntry =>
  parsed.status === "complete" ? { status: "complete", id, file, run: parsed.run } : { status: "invalid", id, file, reason: parsed.reason }

const toParsedRun = (entry: RunEntry): ParsedRun =>
  entry.status === "complete" ? { status: "complete", run: entry.run } : { status: "invalid", reason: entry.reason }

export class RunCache {
  private groups: ReadonlyArray<FolderRuns> = []
  private readonly history = new Map<string, RunEntry>()
  private readonly opened = new Map<string, RunEntry>()
  private readonly files = new Map<string, CachedFile>()
  private readonly versions = new Map<string, number>()
  private readonly loading = new Map<string, number>()
  private readonly published = new Map<string, number>()
  private nextVersion = 0
  private generation = 0
  private readonly listeners = new Set<() => void>()

  get all(): ReadonlyArray<FolderRuns> {
    return this.groups
  }

  begin(): number {
    this.generation += 1

    return this.generation
  }

  beginLoad(source: string): number {
    const version = this.versions.get(source) ?? this.allocateVersion()
    this.versions.set(source, version)
    this.loading.set(source, (this.loading.get(source) ?? 0) + 1)

    return version
  }

  endLoad(source: string): void {
    const remaining = (this.loading.get(source) ?? 0) - 1

    if (remaining > 0) {
      this.loading.set(source, remaining)

      return
    }

    this.loading.delete(source)
    this.versions.delete(source)
    this.published.delete(source)
  }

  isCurrent(source: string, version: number): boolean {
    return this.versions.get(source) === version
  }

  invalidate(source: string): void {
    const root = source.endsWith("/") ? source.slice(0, -1) : source
    const prefix = `${root}/`
    const matches = (key: string): boolean => key === source || key === root || key.startsWith(prefix)

    for (const key of this.files.keys()) {
      if (matches(key)) this.files.delete(key)
    }

    for (const key of this.versions.keys()) {
      if (matches(key)) this.versions.set(key, this.allocateVersion())
    }
  }

  invalidateAll(sources: ReadonlySet<string>): void {
    for (const source of sources) this.invalidate(source)
  }

  cachedFile(source: string, stamp: FileStamp): ParsedRun | undefined {
    const cached = this.files.get(source)

    return cached !== undefined && cached.mtime === stamp.mtime && cached.size === stamp.size ? cached.parsed : undefined
  }

  rememberFile(source: string, version: number, stamp: FileStamp, parsed: ParsedRun): void {
    if (!this.isCurrent(source, version)) return

    this.files.set(source, { ...stamp, parsed })
  }

  set(generation: number, groups: ReadonlyArray<FolderRuns>, loadedVersions?: ReadonlyMap<string, number>): void {
    if (generation !== this.generation) {
      return
    }

    const next = new Map<string, RunEntry>()

    const resolvedGroups = groups.map((group) => ({
      folder: group.folder,
      runs: group.runs.map((entry) => {
        const source = sourceOf(group.folder.key, entry.file)
        const resolved = this.resolveEntry(source, entry, loadedVersions?.get(source))
        next.set(source, resolved)

        if (this.opened.has(source)) this.opened.set(source, resolved)

        return resolved
      })
    }))

    for (const previous of this.history.keys()) {
      if (!next.has(previous)) {
        this.opened.delete(previous)
        this.files.delete(previous)
      }
    }

    this.groups = resolvedGroups
    this.history.clear()

    for (const [source, entry] of next) this.history.set(source, entry)

    this.notify()
  }

  put(source: string, entry: RunEntry, version?: number): void {
    if (version !== undefined && !this.isCurrent(source, version)) return

    this.opened.set(source, entry)

    if (this.history.has(source)) {
      this.history.set(source, entry)

      if (entry.status === "complete") this.replaceListed(source, entry.run)
    }

    if (this.loading.has(source)) {
      const next = this.allocateVersion()
      this.versions.set(source, next)
      this.published.set(source, next)
    }

    this.notify()
  }

  private replaceListed(source: string, run: ReviewRun): void {
    this.groups = this.groups.map((group) => ({
      folder: group.folder,
      runs: group.runs.map((listed) =>
        sourceOf(group.folder.key, listed.file) === source ? toRunEntry(listed.id, listed.file, { status: "complete", run }) : listed
      )
    }))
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

  private allocateVersion(): number {
    this.nextVersion += 1

    return this.nextVersion
  }

  private resolveEntry(source: string, entry: RunEntry, loadedVersion: number | undefined): RunEntry {
    if (loadedVersion !== undefined && (this.published.get(source) ?? 0) > loadedVersion) {
      return this.opened.get(source) ?? entry
    }

    return entry
  }

  private notify(): void {
    for (const listener of this.listeners) listener()
  }
}

export const statUri = (uri: vscode.Uri): Effect.Effect<FileStamp | null> =>
  Effect.promise(() =>
    Promise.resolve(vscode.workspace.fs.stat(uri)).then(
      ({ mtime, size }): FileStamp => ({ mtime, size }),
      () => null
    )
  )

export const recoverRunEntry =
  (id: string, file: string) =>
  <R>(effect: Effect.Effect<RunEntry, FileAccessFailed | NoWorkspaceFolder, R>): Effect.Effect<RunEntry, never, R> =>
    effect.pipe(
      Effect.catchTags({
        FileAccessFailed: (error) => Effect.succeed<RunEntry>({ status: "invalid", id, file, reason: error.detail }),
        NoWorkspaceFolder: () =>
          Effect.succeed<RunEntry>({ status: "invalid", id, file, reason: vscode.l10n.t("Open a folder to see the review history.") })
      })
    )

interface LoadTracker {
  readonly versions: Map<string, number>
  readonly sources: Array<string>
}

const loadEntryCached = (
  cache: RunCache,
  folder: vscode.WorkspaceFolder,
  file: string,
  tracker: LoadTracker
): Effect.Effect<RunEntry, never, FileStore> =>
  Effect.gen(function* () {
    const uri = resolveIn(folder.uri, file)
    const source = uri.toString()
    const id = resultId(file)
    const version = cache.beginLoad(source)
    tracker.sources.push(source)
    tracker.versions.set(source, version)
    const stamp = yield* statUri(uri)

    if (stamp !== null) {
      const cached = cache.cachedFile(source, stamp)

      if (cached !== undefined) return toRunEntry(id, file, cached)
    }

    return yield* loadRunEntry(file).pipe(
      Effect.tap((entry) =>
        Effect.sync(() => {
          if (stamp !== null) cache.rememberFile(source, version, stamp, toParsedRun(entry))
        })
      ),
      recoverRunEntry(id, file)
    )
  })

const listFolderRuns = (
  cache: RunCache,
  folder: vscode.WorkspaceFolder,
  tracker: LoadTracker
): Effect.Effect<ReadonlyArray<RunEntry>, FileAccessFailed | NoWorkspaceFolder, FileStore | Settings> =>
  Effect.gen(function* () {
    const files = yield* listRunFiles()

    const runs = yield* Effect.forEach(files, (file) => loadEntryCached(cache, folder, file, tracker), {
      concurrency: MAX_CONCURRENCY
    })

    return sortRunEntries(runs)
  })

export const loadRuns = (cache: RunCache): Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder> =>
  Effect.suspend(() => {
    const generation = cache.begin()
    const tracker: LoadTracker = { versions: new Map(), sources: [] }

    return Effect.forEach(
      workspaceFolders(),
      (folder) =>
        listFolderRuns(cache, folder, tracker).pipe(
          Effect.provide(folderLayer(folder)),
          Effect.map((runs) => ({ folder: folderRef(folder), runs }))
        ),
      { concurrency: MAX_CONCURRENCY }
    ).pipe(
      Effect.tap((groups) =>
        Effect.sync(() => {
          cache.set(generation, groups, tracker.versions)
        })
      ),
      Effect.asVoid,
      Effect.ensuring(
        Effect.sync(() => {
          for (const source of tracker.sources) cache.endLoad(source)
        })
      )
    )
  })

export const reloadScheduler = (cache: RunCache, run: () => Promise<void>): ((changedUris: ReadonlySet<string>) => void) => {
  let active = false
  let queued = false

  const trigger = (changedUris: ReadonlySet<string>): void => {
    cache.invalidateAll(changedUris)

    if (active) {
      queued = true

      return
    }

    active = true
    void run().finally(() => {
      active = false

      if (queued) {
        queued = false
        trigger(new Set())
      }
    })
  }

  return trigger
}
