import { Context } from "effect"
import type { Effect } from "effect"
import type { FileAccessFailed, NoWorkspaceFolder, ReviewBoardRequestFailed } from "./errors.ts"
import type { ViewerSettings } from "./settings.ts"

export type EntryType = "file" | "directory" | "other"

export interface DirectoryEntry {
  readonly name: string
  readonly type: EntryType
}

export class FileStore extends Context.Service<
  FileStore,
  {
    readonly locate: (path: string) => string
    readonly read: (path: string) => Effect.Effect<Uint8Array, FileAccessFailed | NoWorkspaceFolder>
    readonly write: (path: string, data: Uint8Array) => Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder>
    readonly list: (path: string) => Effect.Effect<ReadonlyArray<DirectoryEntry>, FileAccessFailed | NoWorkspaceFolder>
    readonly exists: (path: string) => Effect.Effect<boolean, FileAccessFailed | NoWorkspaceFolder>
    readonly isDirectory: (path: string) => Effect.Effect<boolean, FileAccessFailed | NoWorkspaceFolder>
    readonly makeDirectory: (path: string) => Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder>
    readonly replace: (path: string, data: Uint8Array) => Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder>
    readonly remove: (path: string) => Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder>
    readonly trash: (path: string) => Effect.Effect<void, FileAccessFailed | NoWorkspaceFolder>
  }
>()("reviewdesk/services/ports/FileStore") {}

export class InputFiles extends Context.Service<
  InputFiles,
  {
    readonly identify: (path: string) => Effect.Effect<string>
    readonly read: (path: string) => Effect.Effect<Uint8Array, FileAccessFailed>
    readonly exists: (path: string) => Effect.Effect<boolean, FileAccessFailed>
  }
>()("reviewdesk/services/ports/InputFiles") {}

export class Entropy extends Context.Service<
  Entropy,
  {
    readonly bytes: (count: number) => Effect.Effect<ReadonlyArray<number>>
  }
>()("reviewdesk/services/ports/Entropy") {}

export class Settings extends Context.Service<
  Settings,
  {
    readonly read: Effect.Effect<ViewerSettings>
  }
>()("reviewdesk/services/ports/Settings") {}

type ApiMethod = "GET" | "POST" | "PUT" | "DELETE"

export interface ApiRequest {
  readonly method: ApiMethod
  readonly path: string
  readonly accept: string
  readonly form?: Readonly<Record<string, string>>
}

export interface ApiReply {
  readonly status: number
  readonly text: string
}

export class ReviewBoardApi extends Context.Service<
  ReviewBoardApi,
  {
    readonly send: (request: ApiRequest) => Effect.Effect<ApiReply, ReviewBoardRequestFailed>
  }
>()("reviewdesk/services/ports/ReviewBoardApi") {}
