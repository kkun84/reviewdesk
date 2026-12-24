import { Context } from "effect"
import type { Effect } from "effect"
import type { FileAccessFailed } from "./errors.ts"
import type { ViewerSettings } from "./settings.ts"

export type EntryType = "file" | "directory" | "other"

export interface DirectoryEntry {
  readonly name: string
  readonly type: EntryType
}

export class FileStore extends Context.Service<
  FileStore,
  {
    readonly read: (path: string) => Effect.Effect<Uint8Array, FileAccessFailed>
    readonly list: (path: string) => Effect.Effect<ReadonlyArray<DirectoryEntry>, FileAccessFailed>
    readonly exists: (path: string) => Effect.Effect<boolean, FileAccessFailed>
    readonly isDirectory: (path: string) => Effect.Effect<boolean, FileAccessFailed>
    readonly replace: (path: string, data: Uint8Array) => Effect.Effect<void, FileAccessFailed>
    readonly remove: (path: string) => Effect.Effect<void, FileAccessFailed>
    readonly trash: (path: string) => Effect.Effect<void, FileAccessFailed>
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
