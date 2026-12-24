import * as vscode from "vscode"
import { documentEntries, documentText, type DocumentEntries, type DocumentRef } from "../../../core/document-ref.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { SCHEME } from "../contribution-names.ts"
import type { RunEffect } from "../index.ts"
import { parseDocumentUri } from "./document-uri.ts"
import { reviewedUris } from "./reviewed-file.ts"

type Node =
  | { readonly type: vscode.FileType.File; readonly contents: string }
  | { readonly type: vscode.FileType.Directory; readonly entries: DocumentEntries }

const nodeOf = (run: ReviewRun, ref: DocumentRef): Node | undefined => {
  const contents = ref.kind === "root" ? undefined : documentText(run, ref)

  if (contents !== undefined) return { type: vscode.FileType.File, contents }

  const entries = documentEntries(run, ref)

  return ref.kind === "root" || entries.size > 0 ? { type: vscode.FileType.Directory, entries } : undefined
}

const nodeAt = (store: RunStore, uri: vscode.Uri): Node => {
  const ref = parseDocumentUri(uri)
  const run = ref === undefined ? undefined : store.run(ref.source)
  const node = ref === undefined || run === undefined ? undefined : nodeOf(run, ref)

  if (node === undefined) throw vscode.FileSystemError.FileNotFound(uri)

  return node
}

const encoder = new TextEncoder()

const readOnly = (uri: vscode.Uri): never => {
  throw vscode.FileSystemError.NoPermissions(uri)
}

export const reviewDocuments = (store: RunStore, run: RunEffect, beforeOpen: (uri: vscode.Uri) => Promise<void>): vscode.Disposable => {
  const changed = new vscode.EventEmitter<Array<vscode.FileChangeEvent>>()
  let reported: ReadonlyMap<string, ReviewRun | undefined> = new Map()
  let stamp = Date.now()

  const reportChanges = (): void => {
    const open = new Map(reviewedUris().map((uri) => [uri.toString(), store.run(parseDocumentUri(uri)?.source ?? "")]))
    const stale = [...open].filter(([key, shown]) => !reported.has(key) || reported.get(key) !== shown)
    reported = open

    if (stale.length === 0) return

    stamp = Date.now()
    changed.fire(stale.map(([key]) => ({ type: vscode.FileChangeType.Changed, uri: vscode.Uri.parse(key) })))
  }

  const loadNodeAt = async (uri: vscode.Uri): Promise<Node> => {
    const source = parseDocumentUri(uri)?.source

    if (source !== undefined && store.content(source) === undefined) await run(store.load(source))

    return nodeAt(store, uri)
  }

  const provider: vscode.FileSystemProvider = {
    onDidChangeFile: changed.event,
    watch: () => vscode.Disposable.from(),
    stat: async (uri) => {
      const node = await loadNodeAt(uri)

      return {
        type: node.type,
        ctime: stamp,
        mtime: stamp,
        size: node.type === vscode.FileType.File ? Buffer.byteLength(node.contents, "utf8") : 0,
        permissions: vscode.FilePermission.Readonly
      }
    },
    readDirectory: async (uri) => {
      const node = await loadNodeAt(uri)

      if (node.type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri)

      return Array.from(node.entries, ([name, type]) => [name, type === "file" ? vscode.FileType.File : vscode.FileType.Directory])
    },
    readFile: async (uri) => {
      await loadNodeAt(uri)
      await beforeOpen(uri)
      const node = nodeAt(store, uri)

      if (node.type !== vscode.FileType.File) throw vscode.FileSystemError.FileIsADirectory(uri)

      return encoder.encode(node.contents)
    },
    createDirectory: readOnly,
    writeFile: readOnly,
    delete: readOnly,
    rename: readOnly
  }

  return vscode.Disposable.from(
    vscode.workspace.registerFileSystemProvider(SCHEME, provider, { isCaseSensitive: true, isReadonly: true }),
    store.onDidChange(reportChanges),
    changed
  )
}
