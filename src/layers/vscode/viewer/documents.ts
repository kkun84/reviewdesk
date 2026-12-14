import * as vscode from "vscode"
import type { ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import type { RunEntry } from "../../../services/history.ts"
import { parseDocumentUri, resolveLocation, runLocations, SCHEME, type DocumentRef } from "./document-uri.ts"
import { findingComments, type FindingComments } from "./finding-comments.ts"
import type { RunCache } from "./run-cache.ts"
import { overviewMarkdown, overviewTitle } from "./run-overview.ts"

type Node =
  | { readonly type: vscode.FileType.File; readonly contents: string }
  | { readonly type: vscode.FileType.Directory; readonly entries: ReadonlyArray<[string, vscode.FileType]> }

const file = (contents: string): Node => ({ type: vscode.FileType.File, contents })

const directory = (entries: ReadonlyArray<[string, vscode.FileType]>): Node => ({ type: vscode.FileType.Directory, entries })

const overviewName = (entry: RunEntry): string => `${overviewTitle(entry)}.md`

const childrenUnder = (paths: ReadonlyArray<string>, prefix: string): ReadonlyArray<[string, vscode.FileType]> => {
  const start = prefix === "" ? "" : `${prefix}/`
  const children = new Map<string, vscode.FileType>()

  for (const path of paths) {
    if (!path.startsWith(start)) continue

    const [name = "", ...rest] = path.slice(start.length).split("/")
    children.set(name, rest.length === 0 ? vscode.FileType.File : vscode.FileType.Directory)
  }

  return [...children]
}

const runPaths = (run: ReviewRun): ReadonlyArray<string> => runLocations(run).map((location) => `${location.segment}/${location.path}`)

const runNode = (entry: RunEntry): Node =>
  directory([[overviewName(entry), vscode.FileType.File], ...(entry.status === "complete" ? childrenUnder(runPaths(entry.run), "") : [])])

const fileNode = (run: ReviewRun, ref: Extract<DocumentRef, { kind: "file" }>): Node | undefined => {
  const at = resolveLocation(run, ref)

  if (at !== undefined) return file(artifactContents(run, at))

  const entries = childrenUnder(runPaths(run), [ref.segment, ...(ref.path === "" ? [] : [ref.path])].join("/"))

  return entries.length === 0 ? undefined : directory(entries)
}

const nodeOf = (cache: RunCache, ref: DocumentRef): Node | undefined => {
  switch (ref.kind) {
    case "folder":
      return directory(cache.runs(ref.folder).map((entry): [string, vscode.FileType] => [entry.id, vscode.FileType.Directory]))
    case "run": {
      const entry = cache.entry(ref.folder, ref.id)

      return entry === undefined ? undefined : runNode(entry)
    }

    case "overview":
      return file(overviewMarkdown(ref, cache.entry(ref.folder, ref.id)))
    case "file":
      break
  }

  const run = cache.run(ref.folder, ref.id)

  return run === undefined ? undefined : fileNode(run, ref)
}

const encoder = new TextEncoder()

const readOnly = (uri: vscode.Uri): never => {
  throw vscode.FileSystemError.NoPermissions(uri)
}

export interface ReviewDocuments {
  readonly disposable: vscode.Disposable
  readonly comments: FindingComments
}

export const reviewDocuments = (cache: RunCache): ReviewDocuments => {
  const comments = findingComments(cache)
  const changed = new vscode.EventEmitter<Array<vscode.FileChangeEvent>>()
  let stamp = Date.now()

  const subscription = cache.onDidChange(() => {
    stamp = Date.now()
    changed.fire(
      vscode.workspace.textDocuments
        .filter((document) => document.uri.scheme === SCHEME)
        .map((document) => ({ type: vscode.FileChangeType.Changed, uri: document.uri }))
    )
  })

  const lookup = (uri: vscode.Uri): Node => {
    const ref = parseDocumentUri(uri)
    const node = ref === undefined ? undefined : nodeOf(cache, ref)

    if (node === undefined) throw vscode.FileSystemError.FileNotFound(uri)

    return node
  }

  const provider: vscode.FileSystemProvider = {
    onDidChangeFile: changed.event,
    watch: () => vscode.Disposable.from(),
    stat: (uri) => {
      const node = lookup(uri)

      return {
        type: node.type,
        ctime: stamp,
        mtime: stamp,
        size: node.type === vscode.FileType.File ? encoder.encode(node.contents).byteLength : 0,
        permissions: vscode.FilePermission.Readonly
      }
    },
    readDirectory: (uri) => {
      const node = lookup(uri)

      if (node.type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri)

      return [...node.entries]
    },
    readFile: async (uri) => {
      const node = lookup(uri)

      if (node.type !== vscode.FileType.File) throw vscode.FileSystemError.FileIsADirectory(uri)

      await comments.prepare(uri)

      return encoder.encode(node.contents)
    },
    createDirectory: readOnly,
    writeFile: readOnly,
    delete: readOnly,
    rename: readOnly
  }

  return {
    disposable: vscode.Disposable.from(
      vscode.workspace.registerFileSystemProvider(SCHEME, provider, { isCaseSensitive: true, isReadonly: true }),
      subscription,
      changed,
      comments.disposable
    ),
    comments
  }
}
