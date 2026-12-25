import * as vscode from "vscode"
import { Effect } from "effect"
import { isChanged, type Changes } from "../../../services/changes.ts"
import { listRunFiles, readRunFile } from "../../../services/history.ts"
import type { FileStamp, FolderListing, ResultFiles, RunStore } from "../../../services/run-store.ts"
import type { FileAccessFailed } from "../../../services/errors.ts"
import { uriKey } from "../uri-key.ts"
import { atUri, folderLayer, folderRef, sourceOf, workspaceFolders } from "../workspace.ts"

export const resultFiles: ResultFiles = {
  stamp: (source) =>
    Effect.promise(() =>
      Promise.resolve(vscode.workspace.fs.stat(vscode.Uri.parse(source))).then(
        ({ mtime, size }): FileStamp | null => ({ mtime, size }),
        () => null
      )
    ),
  read: (source) => {
    const { file, provide } = atUri(vscode.Uri.parse(source))

    return provide(readRunFile(file))
  }
}

const folderListing = (folder: vscode.WorkspaceFolder): FolderListing<FileAccessFailed> => {
  const ref = folderRef(folder)

  return {
    folder: ref,
    list: listRunFiles().pipe(
      Effect.provide(folderLayer(folder)),
      Effect.map((files) => files.map((file) => ({ file, source: sourceOf(ref.key, file) })))
    )
  }
}

export const loadHistory = (store: RunStore, changes: Changes): Effect.Effect<void, FileAccessFailed> =>
  Effect.suspend(() =>
    store.refresh(
      workspaceFolders().map((folder) => folderListing(folder)),
      (source) => isChanged(uriKey(vscode.Uri.parse(source)), changes)
    )
  )
