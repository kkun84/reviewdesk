import { Array as Arr, Result } from "effect"
import {
  array,
  bothSides,
  fail,
  nonEmptyString,
  object,
  oneOf,
  onlyKeys,
  optional,
  parseJson,
  string,
  type JsonObject,
  type Read
} from "./json-reader.ts"
import type { FilePair, PatchedFile } from "./patch.ts"
import { isSafeRelativePath, isWorkspacePath, normalizePath } from "./paths.ts"
import {
  DIFF_STATUSES,
  diffPair,
  type DiffChange,
  type DiffPairOf,
  type DiffSide,
  type DiffState,
  type DiffStatus,
  type Revision
} from "./review-run.ts"
import { isAbsoluteUri, publicUri } from "./uri.ts"

export interface DiffSpec {
  readonly before: DiffState
  readonly after: DiffState
  readonly changes: ReadonlyArray<DiffChange>
}

export type DiffFolders = { readonly [side in DiffSide]: string }

type Checked<A> = Result.Result<A, ReadonlyArray<string>>

const SPEC_KEYS = ["$schema", "before", "after", "changes"]
const FOLDER_STATE_KEYS = ["folder", "label"]
const REVISION_STATE_KEYS = ["repositoryUri", "revisionId", "branch", "label"]
const CHANGE_KEYS = ["status", "before", "after"]

export const readRevision = (json: JsonObject, path: string): Read<Revision> =>
  Result.gen(function* () {
    const repositoryUri = yield* nonEmptyString(json["repositoryUri"], `${path}.repositoryUri`)

    if (!isAbsoluteUri(repositoryUri)) {
      return yield* fail(`${path}.repositoryUri`, `絶対URIではありません(${repositoryUri})`)
    }

    const revisionId = yield* nonEmptyString(json["revisionId"], `${path}.revisionId`)
    const branch = yield* optional(json["branch"], (v) => nonEmptyString(v, `${path}.branch`))

    return { repositoryUri, revisionId, ...(branch === undefined ? {} : { branch }) }
  })

const readLabel = (json: JsonObject, path: string): Read<{ readonly label?: string }> =>
  Result.map(
    optional(json["label"], (v) => string(v, `${path}.label`)),
    (label) => (label === undefined || label === "" ? {} : { label })
  )

const readFolder = (value: unknown, path: string): Read<string> =>
  Result.flatMap(string(value, path), (text) => {
    const folder = normalizePath(text)

    return isWorkspacePath(folder) ? Result.succeed(folder) : fail(path, `ワークスペース内のフォルダを相対パスで書いてください(${text})`)
  })

const hasRevisionFields = (json: JsonObject): boolean =>
  json["revisionId"] !== undefined || json["repositoryUri"] !== undefined || json["branch"] !== undefined

const readDiffState = (value: unknown, path: string): Read<DiffState> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    const label = yield* readLabel(json, path)

    if (json["folder"] === undefined) {
      yield* onlyKeys(json, REVISION_STATE_KEYS, path)

      const revision = yield* readRevision(json, path)

      return { ...label, revision: { ...revision, repositoryUri: publicUri(revision.repositoryUri) } }
    }

    if (hasRevisionFields(json)) {
      return yield* fail(path, "folderとリビジョンの項目は、どちらか一方だけを書きます")
    }

    yield* onlyKeys(json, FOLDER_STATE_KEYS, path)

    return { ...label, folder: yield* readFolder(json["folder"], `${path}.folder`) }
  })

const filePath = (value: unknown, path: string): Read<string | null> =>
  value === undefined || value === null
    ? Result.succeed(null)
    : Result.flatMap(string(value, path), (text) => {
        const normalized = normalizePath(text)

        return isSafeRelativePath(normalized)
          ? Result.succeed(normalized)
          : fail(path, `状態のフォルダ内のファイルを相対パスで書いてください(${text})`)
      })

const readStatusPair = <A>(
  value: unknown,
  path: string,
  readSide: (side: unknown, sidePath: string, name: DiffSide) => Read<A | null>,
  mismatch: (status: DiffStatus) => string
): Read<DiffPairOf<A>> =>
  Result.gen(function* () {
    const json = yield* object(value, path)
    yield* onlyKeys(json, CHANGE_KEYS, path)
    const status = yield* oneOf(json["status"], DIFF_STATUSES, `${path}.status`)
    const before = yield* readSide(json["before"], `${path}.before`, "before")
    const after = yield* readSide(json["after"], `${path}.after`, "after")

    return diffPair(status, before, after) ?? (yield* fail(path, mismatch(status)))
  })

const ONE_SIDED: ReadonlyMap<DiffStatus, string> = new Map([
  ["added", "addedにはafterだけを書きます"],
  ["deleted", "deletedにはbeforeだけを書きます"]
])

const readChange = (value: unknown, path: string): Read<DiffChange> =>
  readStatusPair(value, path, filePath, (status) => ONE_SIDED.get(status) ?? `${status}にはbeforeとafterの両方を書きます`)

const duplicatedAfters = (changes: ReadonlyArray<DiffChange>, sourceFile: string): ReadonlyArray<string> => {
  const afters = changes.map((change) => change.after)

  return changes.flatMap((change, at) =>
    change.after !== null && afters.indexOf(change.after) !== at
      ? [`${sourceFile}: changes[${at}].after: 変更後のファイルパスが複数の変更で重複しています(${change.after})`]
      : []
  )
}

interface SpecHead extends Omit<DiffSpec, "changes"> {
  readonly items: ReadonlyArray<unknown>
}

const readHead = (json: JsonObject, sourceFile: string): Read<SpecHead> =>
  Result.gen(function* () {
    yield* onlyKeys(json, SPEC_KEYS, sourceFile)

    return {
      before: yield* readDiffState(json["before"], `${sourceFile}: before`),
      after: yield* readDiffState(json["after"], `${sourceFile}: after`),
      items: yield* array(json["changes"], `${sourceFile}: changes`)
    }
  })

export const parseDiffSpec = (text: string, sourceFile: string): Checked<DiffSpec> => {
  const head = Result.flatMap(
    Result.flatMap(parseJson(text, sourceFile), (json) => object(json, sourceFile)),
    (json) => readHead(json, sourceFile)
  )

  if (Result.isFailure(head)) return Result.fail([head.failure])

  const { items, ...states } = head.success
  const [changes, unreadable] = Arr.separate(items.map((item, at) => readChange(item, `${sourceFile}: changes[${at}]`)))
  const errors = unreadable.length > 0 ? unreadable : duplicatedAfters(changes, sourceFile)

  return errors.length > 0 ? Result.fail(errors) : Result.succeed({ ...states, changes })
}

const sideFolder = (state: DiffState, extracted: string | undefined, side: DiffSide): Read<string> => {
  const option = `--${side}-dir`

  if (state.folder !== undefined) {
    return extracted === undefined ? Result.succeed(state.folder) : fail(option, `${side}にfolderを指定した時は使えません`)
  }

  return extracted === undefined
    ? fail(option, `${side}にリビジョンを指定した時は、そのリビジョンを取り出したフォルダを指定してください`)
    : Result.succeed(extracted)
}

export const resolveDiffFolders = (spec: DiffSpec, extracted: Partial<DiffFolders>): Checked<DiffFolders> =>
  bothSides(sideFolder(spec.before, extracted.before, "before"), sideFolder(spec.after, extracted.after, "after"))

const GONE: ReadonlySet<DiffStatus> = new Set(["deleted", "renamed"])

const pairKey = (before: string | null, after: string | null): string => JSON.stringify([before, after])

const describePair = ({ before, after }: FilePair): string => {
  if (before === after) return `${after}の変更`

  if (before === null) return `追加した${after}(added)`

  return after === null ? `削除した${before}(deleted)` : `${before}から${after}への変更(renamedかcopied)`
}

export interface ListedFile {
  readonly file: PatchedFile
  readonly change: DiffChange
}

interface ListedFiles {
  readonly listed: ReadonlyArray<ListedFile>
  readonly unlisted: ReadonlyArray<string>
}

export const listedFiles = (changes: ReadonlyArray<DiffChange>, files: ReadonlyArray<PatchedFile>): ListedFiles => {
  const byAfter = new Map(changes.map((change) => [change.after, change]))
  const byPair = new Map(changes.map((change) => [pairKey(change.before, change.after), change]))
  const byGone = new Map(changes.flatMap((change) => (GONE.has(change.status) ? [[change.before, change]] : [])))

  const changeOf = ({ before, after }: FilePair): DiffChange | undefined =>
    before === after ? (byAfter.get(after) ?? byGone.get(before)) : byPair.get(pairKey(before, after))

  const [listed, unlisted] = Arr.partition(files, (file) => {
    const change = changeOf(file)

    return change === undefined ? Result.fail(describePair(file)) : Result.succeed({ file, change })
  })

  return { listed, unlisted: Arr.dedupe(unlisted) }
}
