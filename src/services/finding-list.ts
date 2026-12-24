import { Effect, Option, Schema } from "effect"
import { joinPath } from "../core/paths.ts"
import { findingViews, openCount, type CurrentFiles, type FindingView } from "../core/replies.ts"
import type { ReviewRun } from "../core/review-run.ts"
import type { ResultFileError } from "./errors.ts"
import { FileStore } from "./ports.ts"
import { loadRun, readCurrentFile } from "./result-file.ts"

export class WrongWorkspace extends Schema.TaggedError<WrongWorkspace, { readonly brand: unique symbol }>()("WrongWorkspace", {
  folder: Schema.String
}) {}

export type FindingListError = ResultFileError | WrongWorkspace

interface FindingList {
  readonly open: number
  readonly findings: ReadonlyArray<FindingView>
}

const currentFiles = Effect.fn("currentFiles")(function* (run: ReviewRun) {
  const files = new Set(findingViews(run).flatMap((view) => (view.workspaceFile === undefined ? [] : [view.workspaceFile])))

  const read = Effect.fn("readCurrent")(function* (path: string) {
    return [path, yield* readCurrentFile(path)] as const
  })

  return new Map(yield* Effect.forEach(files, read, { concurrency: 16 })) satisfies CurrentFiles
})

const reviewedFolder = Effect.fn("reviewedFolder")(function* (file: string, reviewed: ReadonlyArray<string>) {
  const store = yield* FileStore
  const parents = file.split("/").slice(0, -1)
  const folders = ["", ...parents.map((_, at) => parents.slice(0, parents.length - at).join("/"))]

  const hasReviewed = (folder: string) =>
    Effect.map(
      Effect.forEach(reviewed, (path) => store.exists(joinPath(folder, path)), { concurrency: 16 }),
      (found) => found.includes(true)
    )

  return Option.getOrElse(yield* Effect.findFirst(folders, hasReviewed), () => "")
})

export const listFindings = Effect.fn("listFindings")(function* (file: string) {
  const run = yield* loadRun(file)
  const files = yield* currentFiles(run)
  const folder = yield* reviewedFolder(file, [...files.keys()])

  if (folder !== "") return yield* new WrongWorkspace({ folder })

  return { open: openCount(run), findings: findingViews(run, files) } satisfies FindingList
}) satisfies (file: string) => Effect.Effect<FindingList, FindingListError, FileStore>
