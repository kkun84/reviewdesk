import * as vscode from "vscode"
import { Effect } from "effect"
import { isChanged, type Changes } from "../../../services/changes.ts"
import { FileAccessFailed } from "../../../services/errors.ts"
import { listRunFiles, readRunFile } from "../../../services/history.ts"
import type { FileStamp, ResultFiles, RunStore } from "../../../services/run-store.ts"
import { errorMessage } from "../notifier.ts"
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

    return provide(readRunFile(file)).pipe(
      Effect.catchTag("NoWorkspaceFolder", (error) => Effect.fail(new FileAccessFailed({ path: source, detail: errorMessage(error) })))
    )
  }
}

const listFolder = (folder: vscode.WorkspaceFolder) => {
  const ref = folderRef(folder)

  return listRunFiles().pipe(
    Effect.provide(folderLayer(folder)),
    Effect.map((files) => ({ folder: ref, files: files.map((file) => ({ file, source: sourceOf(ref.key, file) })) }))
  )
}

export const loadHistory = (store: RunStore, changes: Changes) =>
  Effect.forEach(workspaceFolders(), listFolder, { concurrency: "unbounded" }).pipe(
    Effect.flatMap((folders) => store.refresh(folders, (source) => isChanged(uriKey(vscode.Uri.parse(source)), changes)))
  )
