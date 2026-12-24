import { Context, Effect, Layer, Ref } from "effect"
import { isAbsolutePath, isWorkspacePath } from "../../core/paths.ts"
import { FileAccessFailed } from "../../services/errors.ts"
import { Entropy, FileStore, InputFiles, Settings, type DirectoryEntry, type EntryType } from "../../services/ports.ts"
import { DEFAULT_HISTORY_FOLDER, type ViewerSettings } from "../../services/settings.ts"

export interface TestOptions {
  readonly files?: Readonly<Record<string, string | Uint8Array>>
  readonly others?: ReadonlyArray<string>
  readonly settings?: Partial<ViewerSettings>
  readonly failingPaths?: ReadonlyArray<string>
  readonly unlistablePaths?: ReadonlyArray<string>
  readonly linksToOutside?: ReadonlyArray<string>
  readonly trashUnavailable?: boolean
  readonly entropy?: ReadonlyArray<number>
}

interface TestState {
  readonly files: ReadonlyMap<string, Uint8Array>
  readonly directories: ReadonlySet<string>
  readonly trashed: ReadonlyArray<string>
}

export class TestFiles extends Context.Service<
  TestFiles,
  { readonly read: Effect.Effect<ReadonlyMap<string, Uint8Array>>; readonly state: Effect.Effect<TestState> }
>()("reviewdesk/layers/test/TestFiles") {}

const WORKSPACE = "/workspace"

const isUnder = (path: string, folder: string): boolean => folder === "" || path === folder || path.startsWith(`${folder}/`)

const encode = (value: string | Uint8Array): Uint8Array => (value instanceof Uint8Array ? value : new TextEncoder().encode(value))

export const parentsOf = (path: string): ReadonlyArray<string> => {
  const segments = path.split("/")

  return segments.slice(0, -1).map((_, at) => segments.slice(0, at + 1).join("/"))
}

const entriesOf = (state: TestState, others: ReadonlyArray<string>, folder: string): ReadonlyArray<DirectoryEntry> => {
  const prefix = folder === "" ? "" : `${folder}/`
  const entries = new Map<string, EntryType>()

  const add = (path: string, type: EntryType): void => {
    if (!path.startsWith(prefix)) return
    const [name = "", ...rest] = path.slice(prefix.length).split("/")

    if (name === "") return

    entries.set(name, rest.length > 0 ? "directory" : type)
  }

  for (const path of state.files.keys()) add(path, "file")

  for (const path of state.directories) add(path, "directory")

  for (const path of others) add(path, "other")

  return [...entries].map(([name, type]) => ({ name, type }))
}

const checkedPath = (
  path: string,
  allowed: (path: string) => boolean,
  { failingPaths = [] }: TestOptions
): Effect.Effect<void, FileAccessFailed> => {
  if (!allowed(path)) return Effect.fail(new FileAccessFailed({ path, detail: "outside the workspace" }))

  return failingPaths.includes(path) ? Effect.fail(new FileAccessFailed({ path, detail: "test" })) : Effect.void
}

const contentOf = ({ files }: TestState, path: string): Effect.Effect<Uint8Array, FileAccessFailed> => {
  const content = files.get(path)

  return content === undefined ? Effect.fail(new FileAccessFailed({ path, detail: "not found" })) : Effect.succeed(content)
}

const holds = ({ files, directories }: TestState, path: string): boolean =>
  [...files.keys(), ...directories].some((entry) => isUnder(entry, path))

const inputFiles = (state: Ref.Ref<TestState>, options: TestOptions): typeof InputFiles.Service => {
  const inspect = (path: string): Effect.Effect<TestState, FileAccessFailed> =>
    Effect.andThen(
      checkedPath(path, (given) => isWorkspacePath(given) || isAbsolutePath(given), options),
      Ref.get(state)
    )

  return {
    identify: (path) => Effect.succeed(path.startsWith(`${WORKSPACE}/`) ? path.slice(WORKSPACE.length + 1) : path),
    read: (path) => Effect.flatMap(inspect(path), (current) => contentOf(current, path)),
    exists: (path) => Effect.map(inspect(path), (current) => holds(current, path))
  }
}

const fileStore = (state: Ref.Ref<TestState>, options: TestOptions): typeof FileStore.Service => {
  const others = options.others ?? []

  const { linksToOutside = [], unlistablePaths = [] } = options

  const isInside = (path: string): boolean => isWorkspacePath(path) && !linksToOutside.some((link) => isUnder(path, link))

  const guard = (path: string): Effect.Effect<void, FileAccessFailed> => checkedPath(path, isInside, options)

  const update = (path: string, change: (current: TestState) => TestState): Effect.Effect<void, FileAccessFailed> =>
    guard(path).pipe(Effect.andThen(Ref.update(state, change)))

  const inspect = <A>(path: string, look: (current: TestState) => A): Effect.Effect<A, FileAccessFailed> =>
    guard(path).pipe(Effect.andThen(Ref.get(state)), Effect.map(look))

  const write = (path: string, data: Uint8Array): Effect.Effect<void, FileAccessFailed> =>
    update(path, (current) => ({
      ...current,
      files: new Map(current.files).set(path, data),
      directories: new Set([...current.directories, ...parentsOf(path)])
    }))

  return {
    locate: (path) => (path === "" ? WORKSPACE : `${WORKSPACE}/${path}`),
    read: (path) =>
      Effect.flatMap(
        inspect(path, (current) => current),
        (current) => contentOf(current, path)
      ),
    write,
    list: (path) =>
      inspect(path, (current) => current.files.has(path) || (others.includes(path) && !holds(current, path))).pipe(
        Effect.filterOrFail(
          () => !unlistablePaths.includes(path),
          () => new FileAccessFailed({ path, detail: "permission denied" })
        ),
        Effect.flatMap((file) =>
          file
            ? Effect.fail(new FileAccessFailed({ path, detail: "not a directory" }))
            : inspect(path, (current) => entriesOf(current, others, path))
        )
      ),
    exists: (path) => inspect(path, (current) => others.includes(path) || holds(current, path)),
    isDirectory: (path) => inspect(path, (current) => holds(current, path) && !current.files.has(path)),
    makeDirectory: (path) =>
      update(path, (current) => ({ ...current, directories: new Set([...current.directories, ...parentsOf(`${path}/x`)]) })),
    replace: write,
    remove: (path) => update(path, (current) => without(current, path)),
    trash: (path) =>
      options.trashUnavailable === true
        ? guard(path).pipe(Effect.andThen(Effect.fail(new FileAccessFailed({ path, detail: "no trash" }))))
        : update(path, (current) => ({ ...without(current, path), trashed: [...current.trashed, path] }))
  }
}

const without = (current: TestState, path: string): TestState => ({
  ...current,
  files: new Map([...current.files].filter(([file]) => !isUnder(file, path))),
  directories: new Set([...current.directories].filter((directory) => !isUnder(directory, path)))
})

export const testLayer = (options: TestOptions = {}): Layer.Layer<FileStore | InputFiles | Entropy | Settings | TestFiles> =>
  Layer.unwrap(
    Effect.gen(function* () {
      const state = yield* Ref.make<TestState>({
        files: new Map(Object.entries(options.files ?? {}).map(([path, content]) => [path, encode(content)])),
        directories: new Set(),
        trashed: []
      })

      const counter = yield* Ref.make(0)

      return Layer.mergeAll(
        Layer.succeed(FileStore, fileStore(state, options)),
        Layer.succeed(InputFiles, inputFiles(state, options)),
        Layer.succeed(Entropy, {
          bytes: (count) =>
            Ref.getAndUpdate(counter, (value) => value + count).pipe(
              Effect.map((start) =>
                Array.from({ length: count }, (_, at) => (options.entropy === undefined ? (start + at) % 256 : (options.entropy[at] ?? 0)))
              )
            )
        }),
        Layer.succeed(Settings, { read: Effect.succeed({ historyFolder: DEFAULT_HISTORY_FOLDER, ...options.settings }) }),
        Layer.succeed(TestFiles, { read: Ref.get(state).pipe(Effect.map((current) => current.files)), state: Ref.get(state) })
      )
    })
  )
