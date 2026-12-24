import { Effect, Semaphore } from "effect"
import { resultId, type ReviewRun } from "../core/review-run.ts"
import type { FileAccessFailed } from "./errors.ts"
import { invalid, sortRuns, type RunContent, type RunEntry } from "./history.ts"

export interface FolderRef {
  readonly key: string
  readonly name: string
}

interface ListedFile {
  readonly file: string
  readonly source: string
}

interface ListedFolder {
  readonly folder: FolderRef
  readonly files: ReadonlyArray<ListedFile>
}

export interface FolderListing<E> {
  readonly folder: FolderRef
  readonly list: Effect.Effect<ReadonlyArray<ListedFile>, E>
}

export type HistoryRun = RunEntry & { readonly source: string }

interface FolderRuns {
  readonly folder: FolderRef
  readonly runs: ReadonlyArray<HistoryRun>
}

export interface FileStamp {
  readonly mtime: number
  readonly size: number
}

export interface ResultFiles {
  readonly stamp: (source: string) => Effect.Effect<FileStamp | null>
  readonly read: (source: string) => Effect.Effect<RunContent, FileAccessFailed>
}

interface Subscription {
  readonly dispose: () => void
}

interface ResultSlot {
  readonly turn: Semaphore.Semaphore
  stamp: FileStamp | null
  content: RunContent | undefined
}

const MAX_CONCURRENCY = 16

const sameStamp = (left: FileStamp | null, right: FileStamp | null): boolean =>
  left !== null && right !== null && left.mtime === right.mtime && left.size === right.size

interface WrittenRun {
  readonly run: ReviewRun
}

export interface RunStore {
  readonly history: () => ReadonlyArray<FolderRuns>
  readonly content: (source: string) => RunContent | undefined
  readonly run: (source: string) => ReviewRun | undefined
  readonly load: (source: string, changed?: boolean) => Effect.Effect<RunContent>
  readonly write: <A extends WrittenRun, E, R>(source: string, write: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>
  readonly refresh: <E>(folders: ReadonlyArray<FolderListing<E>>, isChanged: (source: string) => boolean) => Effect.Effect<void, E>
  readonly onDidChange: (listener: () => void) => Subscription
}

const sourcesOf = (folders: ReadonlyArray<ListedFolder>): ReadonlySet<string> =>
  new Set(folders.flatMap(({ files }) => files.map(({ source }) => source)))

const listFolders = <E>(folders: ReadonlyArray<FolderListing<E>>) =>
  Effect.partition(folders, ({ folder, list }) => Effect.map(list, (files): ListedFolder => ({ folder, files })), {
    concurrency: MAX_CONCURRENCY
  })

const keepUnlisted = (
  folders: ReadonlyArray<{ readonly folder: FolderRef }>,
  before: ReadonlyArray<ListedFolder>,
  listed: ReadonlyArray<ListedFolder>
): ReadonlyArray<ListedFolder> => {
  const latest = new Map([...before, ...listed].map(({ folder, files }) => [folder.key, files]))

  return folders.map(({ folder }) => ({ folder, files: latest.get(folder.key) ?? [] }))
}

const resultSlots = () => {
  const slots = new Map<string, ResultSlot>()

  return {
    content: (source: string): RunContent | undefined => slots.get(source)?.content,
    inTurn: <A, E, R>(source: string, use: (slot: ResultSlot) => Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
      Effect.suspend(() => {
        const slot = slots.get(source) ?? { turn: Semaphore.makeUnsafe(1), stamp: null, content: undefined }
        slots.set(source, slot)

        return Semaphore.withPermit(slot.turn, use(slot))
      })
  }
}

const fill = (slot: ResultSlot, stamp: FileStamp | null, content: RunContent): RunContent => {
  slot.stamp = stamp
  slot.content = content

  return content
}

export const runStore = (files: ResultFiles): RunStore => {
  const { content, inTurn } = resultSlots()
  const listeners = new Set<() => void>()
  let folders: ReadonlyArray<ListedFolder> = []

  const notify = (): void => {
    for (const listener of listeners) listener()
  }

  const read = (source: string, changed: boolean): Effect.Effect<RunContent> =>
    inTurn(source, (slot) =>
      Effect.flatMap(files.stamp(source), (stamp) =>
        slot.content !== undefined && !changed && sameStamp(slot.stamp, stamp)
          ? Effect.succeed(slot.content)
          : files.read(source).pipe(
              Effect.map((found) => fill(slot, stamp, found)),
              Effect.catchTag("FileAccessFailed", ({ detail }) => Effect.sync(() => fill(slot, null, invalid(detail))))
            )
      )
    )

  const forget = (source: string): Effect.Effect<void> =>
    inTurn(source, (slot) =>
      Effect.sync(() => {
        slot.stamp = null
        slot.content = undefined
      })
    )

  return {
    history: () =>
      folders.map(({ folder, files: listed }) => ({
        folder,
        runs: sortRuns(
          listed.flatMap(({ file, source }): ReadonlyArray<HistoryRun> => {
            const found = content(source)

            return found === undefined ? [] : [{ ...found, id: resultId(file), file, source }]
          })
        )
      })),
    content,
    run: (source) => {
      const found = content(source)

      return found?.status === "complete" ? found.run : undefined
    },
    load: (source, changed = false) =>
      Effect.suspend(() => {
        const before = content(source)

        return Effect.tap(read(source, changed), (found) =>
          Effect.sync(() => {
            if (found !== before) notify()
          })
        )
      }),
    write: (source, write) =>
      inTurn(source, (slot) => Effect.tap(write, ({ run }) => Effect.sync(() => fill(slot, null, { status: "complete", run })))).pipe(
        Effect.tap(() => Effect.sync(notify))
      ),
    refresh: Effect.fnUntraced(function* (next, isChanged) {
      const [listed, [failure]] = yield* listFolders(next)
      yield* Effect.forEach(sourcesOf(listed), (source) => read(source, isChanged(source)), { concurrency: MAX_CONCURRENCY })

      const shown = keepUnlisted(next, folders, listed)
      const kept = sourcesOf(shown)
      const gone = [...sourcesOf(folders)].filter((source) => !kept.has(source))

      yield* Effect.forEach(gone, forget)
      folders = shown
      notify()

      return yield* failure === undefined ? Effect.void : Effect.fail(failure)
    }),
    onDidChange: (listener) => {
      listeners.add(listener)

      return {
        dispose: () => {
          listeners.delete(listener)
        }
      }
    }
  }
}
