import * as vscode from "vscode"
import { Effect } from "effect"
import type { ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { SCHEME } from "../contribution-names.ts"
import { parseDocumentUri, resolveCriterion, resolveLocation, runLocations, type DocumentRef } from "./document-uri.ts"
import { reviewedUris } from "./reviewed-file.ts"

type Node =
  | { readonly type: vscode.FileType.File; readonly contents: string }
  | { readonly type: vscode.FileType.Directory; readonly entries: ReadonlyArray<[string, vscode.FileType]> }

const file = (contents: string): Node => ({ type: vscode.FileType.File, contents })

const directory = (entries: ReadonlyArray<[string, vscode.FileType]>): Node => ({ type: vscode.FileType.Directory, entries })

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

const fileNode = (run: ReviewRun, ref: Extract<DocumentRef, { kind: "file" }>): Node | undefined => {
  const criterion = resolveCriterion(run, ref)

  if (criterion !== undefined) return file(criterion.document.body)

  const at = resolveLocation(run, ref)

  if (at !== undefined) return file(artifactContents(run, at))

  const entries = childrenUnder(runPaths(run), [ref.segment, ...(ref.path === "" ? [] : [ref.path])].join("/"))

  return entries.length === 0 ? undefined : directory(entries)
}

const nodeOf = (run: ReviewRun, ref: DocumentRef): Node | undefined =>
  ref.kind === "root" ? directory(childrenUnder(runPaths(run), "")) : fileNode(run, ref)

const nodeAt = (store: RunStore, uri: vscode.Uri): Node => {
  const ref = parseDocumentUri(uri)
  const run = ref === undefined ? undefined : store.run(ref.source)
  const node = ref === undefined || run === undefined ? undefined : nodeOf(run, ref)

  if (node === undefined) throw vscode.FileSystemError.FileNotFound(uri)

  return node
}

const loadNodeAt = async (store: RunStore, uri: vscode.Uri): Promise<Node> => {
  const source = parseDocumentUri(uri)?.source

  if (source !== undefined && store.content(source) === undefined) await Effect.runPromise(store.load(source))

  return nodeAt(store, uri)
}

const encoder = new TextEncoder()

const readOnly = (uri: vscode.Uri): never => {
  throw vscode.FileSystemError.NoPermissions(uri)
}

export const reviewDocuments = (store: RunStore, beforeOpen: (uri: vscode.Uri) => Promise<void>): vscode.Disposable => {
  const changed = new vscode.EventEmitter<Array<vscode.FileChangeEvent>>()
  let reported: ReadonlyMap<string, ReviewRun | undefined> = new Map()
  let stamp = Date.now()

  const reportChanges = (): void => {
    const open = new Map(reviewedUris().map((uri) => [uri.toString(), store.run(parseDocumentUri(uri)?.source ?? "")]))
    const stale = [...open].filter(([key, run]) => !reported.has(key) || reported.get(key) !== run)
    reported = open

    if (stale.length === 0) return

    stamp = Date.now()
    changed.fire(stale.map(([key]) => ({ type: vscode.FileChangeType.Changed, uri: vscode.Uri.parse(key) })))
  }

  const provider: vscode.FileSystemProvider = {
    onDidChangeFile: changed.event,
    watch: () => vscode.Disposable.from(),
    stat: async (uri) => {
      const node = await loadNodeAt(store, uri)

      return {
        type: node.type,
        ctime: stamp,
        mtime: stamp,
        size: node.type === vscode.FileType.File ? Buffer.byteLength(node.contents, "utf8") : 0,
        permissions: vscode.FilePermission.Readonly
      }
    },
    readDirectory: async (uri) => {
      const node = await loadNodeAt(store, uri)

      if (node.type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri)

      return [...node.entries]
    },
    readFile: async (uri) => {
      await loadNodeAt(store, uri)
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
