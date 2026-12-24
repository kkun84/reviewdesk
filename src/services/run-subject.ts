import { Effect, Result } from "effect"
import type { Subject } from "../core/assemble.ts"
import { parseDiffSpec, resolveDiffFolders, listedFiles, type DiffFolders, type ListedFile } from "../core/diff-spec.ts"
import { differingLine, parsePatch, type ChangedLines } from "../core/patch.ts"
import { baseName, isWithin, isWorkspacePath, joinPath, normalizePath } from "../core/paths.ts"
import type { DiffSide, Target } from "../core/review-run.ts"
import { InvalidTarget } from "./errors.ts"
import { FileStore, InputFiles } from "./ports.ts"
import { both, readFileText, readInputText, type FileReader } from "./run-text.ts"

export type SubjectInput =
  | { readonly kind: "paths"; readonly targets: ReadonlyArray<string> }
  | {
      readonly kind: "diff"
      readonly diffFile: string
      readonly changesFile: string
      readonly extracted: Partial<DiffFolders>
    }

type DiffSubject = Extract<Subject, { readonly kind: "diff" }>

export interface ResolvedSubject {
  readonly subject: Subject
  readonly changedLines?: ChangedLines
}

const SIDES = ["before", "after"] as const satisfies ReadonlyArray<DiffSide>

export const STATE_NAMES = { before: "変更前の状態", after: "変更後の状態" } as const

const isDirectory = Effect.fn("isDirectory")(function* (path: string) {
  if (path === "") return true

  const store = yield* FileStore
  const entries = yield* store.list(path.slice(0, Math.max(0, path.lastIndexOf("/"))))
  const type = entries.find((entry) => entry.name === baseName(path))?.type

  if (type === "other") return (yield* store.exists(path)) ? yield* store.isDirectory(path) : undefined

  return type === undefined ? undefined : type === "directory"
})

const checkedTargets = Effect.fn("checkedTargets")(function* (targets: ReadonlyArray<string>) {
  const normalized = [...new Set(targets.map((target) => normalizePath(target)))]
  const outside = normalized.filter((path) => !isWorkspacePath(path))

  if (outside.length > 0) {
    return yield* new InvalidTarget({ detail: `ワークスペース内の相対パスで指定してください: ${outside.join(", ")}` })
  }

  const found = yield* Effect.forEach(normalized, (path) => Effect.map(isDirectory(path), (directory) => ({ path, directory })))
  const missing = found.flatMap(({ path, directory }) => (directory === undefined ? [path] : []))

  if (missing.length > 0) {
    return yield* new InvalidTarget({ detail: `見つかりません: ${missing.join(", ")}` })
  }

  return found
    .filter(({ path }) => !normalized.some((other) => other !== path && isWithin(path, other)))
    .map(({ path, directory }): Target => ({ path, directory: directory === true }))
})

export const filesOfSide = (subject: Subject, side: DiffSide | undefined): Effect.Effect<FileReader, never, FileStore | InputFiles> =>
  subject.kind === "diff" && side !== undefined && subject.spec[side].folder === undefined ? InputFiles : FileStore

const missingChanges = Effect.fn("missingChanges")(function* (subject: DiffSubject) {
  const { spec, folders, changesFile } = subject

  const listed = spec.changes.flatMap((change, at) =>
    SIDES.flatMap((side) => {
      const path = change[side]

      return path === null ? [] : [{ side, path, at }]
    })
  )

  const missing = yield* Effect.filter(listed, ({ side, path }) =>
    filesOfSide(subject, side).pipe(
      Effect.flatMap((files) => files.exists(joinPath(folders[side], path))),
      Effect.map((exists) => !exists)
    )
  )

  return missing.map(({ side, path, at }) => `${changesFile}: changes[${at}].${side}: ${STATE_NAMES[side]}にありません(${path})`)
})

const staleLines = Effect.fn("staleLines")(function* (subject: DiffSubject, listed: ReadonlyArray<ListedFile>, diffFile: string) {
  const sides = listed.flatMap(({ file, change }) =>
    SIDES.flatMap((side) => {
      const path = change[side]

      return path === null ? [] : [{ side, path, blocks: file.blocks[side] }]
    })
  )

  const found = yield* Effect.forEach(sides, ({ side, path, blocks }) =>
    Effect.gen(function* () {
      const target = joinPath(subject.folders[side], path)
      const file = yield* readFileText(yield* filesOfSide(subject, side), target)
      const line = file.kind === "text" ? differingLine(blocks, file.text) : undefined

      return line === undefined
        ? []
        : [
            `${diffFile}: ${path}の${line}行目が、${STATE_NAMES[side]}のファイル(${target})と違います。差分を作った後にファイルが変わったなら、差分を作り直して、指摘の行を確かめ直してください。作り直しても違うなら、そのファイルを差分と変更の一覧から外してください`
          ]
    })
  )

  return found.flat()
})

const readSpec = Effect.fn("readSpec")(function* (changesFile: string) {
  const text = yield* readInputText(changesFile, "変更の一覧")

  return Result.isSuccess(text) ? parseDiffSpec(text.success, changesFile) : Result.fail([text.failure])
})

const readPatch = Effect.fn("readPatch")(function* (diffFile: string) {
  const text = yield* readInputText(diffFile, "差分")

  if (Result.isFailure(text)) return Result.fail([text.failure])

  const patch = parsePatch(text.success)

  return patch.ok ? Result.succeed(patch) : Result.fail(patch.errors.map((error) => `${diffFile}: ${error}`))
})

const resolveDiff = Effect.fn("resolveDiff")(function* ({
  diffFile,
  changesFile,
  extracted
}: Extract<SubjectInput, { readonly kind: "diff" }>) {
  const read = both(yield* readSpec(changesFile), yield* readPatch(diffFile))

  if (Result.isFailure(read)) return Result.fail(read.failure)

  const [spec, patch] = read.success
  const folders = resolveDiffFolders(spec, extracted)

  if (Result.isFailure(folders)) return Result.fail(folders.failure)

  const subject: DiffSubject = { kind: "diff", spec, folders: folders.success, changesFile }

  const { listed, unlisted } = listedFiles(spec.changes, patch.files)

  const incomplete = [
    ...unlisted.map(
      (pair) =>
        `${diffFile}: ${pair}が、${changesFile}の変更の一覧にありません。差分のパスは、それぞれの状態のフォルダからの相対パスにしてください`
    ),
    ...(yield* missingChanges(subject))
  ]

  const errors = incomplete.length > 0 ? incomplete : yield* staleLines(subject, listed, diffFile)

  return errors.length > 0 ? Result.fail(errors) : Result.succeed<ResolvedSubject>({ subject, changedLines: patch.changed })
})

export const resolveSubject = Effect.fn("resolveSubject")(function* (input: SubjectInput) {
  return input.kind === "diff"
    ? yield* resolveDiff(input)
    : Result.succeed<ResolvedSubject>({ subject: { kind: "paths", targets: yield* checkedTargets(input.targets) } })
})
