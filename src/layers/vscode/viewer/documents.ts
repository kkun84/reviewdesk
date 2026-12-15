import * as vscode from "vscode"
import { Effect } from "effect"
import type { ReviewRun } from "../../../core/review-run.ts"
import { criterionFileText } from "../../../core/front-matter.ts"
import { artifactContents } from "../../../core/run-view.ts"
import { parseDocumentUri, resolveCriterion, resolveLocation, runLocations, SCHEME, type DocumentRef } from "./document-uri.ts"
import { findingComments, type FindingComments } from "./finding-comments.ts"
import { overviewEditor } from "./overview-editor.ts"
import { loadResultUri } from "./result-uri.ts"
import type { RunCache } from "./run-cache.ts"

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

  if (criterion !== undefined) return file(criterionFileText(criterion))

  const at = resolveLocation(run, ref)

  if (at !== undefined) return file(artifactContents(run, at))

  const entries = childrenUnder(runPaths(run), [ref.segment, ...(ref.path === "" ? [] : [ref.path])].join("/"))

  return entries.length === 0 ? undefined : directory(entries)
}

const ensureRun = async (cache: RunCache, source: string): Promise<ReviewRun | undefined> => {
  if (cache.entry(source) === undefined) {
    cache.put(source, await Effect.runPromise(loadResultUri(vscode.Uri.parse(source))))
  }

  return cache.run(source)
}

const nodeOf = async (cache: RunCache, ref: DocumentRef): Promise<Node | undefined> => {
  const run = await ensureRun(cache, ref.source)

  if (run === undefined) return undefined

  return ref.kind === "root" ? directory(childrenUnder(runPaths(run), "")) : fileNode(run, ref)
}

const encoder = new TextEncoder()

const readOnly = (uri: vscode.Uri): never => {
  throw vscode.FileSystemError.NoPermissions(uri)
}

interface ReviewDocuments {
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

  const lookup = async (uri: vscode.Uri): Promise<Node> => {
    const ref = parseDocumentUri(uri)
    const node = ref === undefined ? undefined : await nodeOf(cache, ref)

    if (node === undefined) throw vscode.FileSystemError.FileNotFound(uri)

    return node
  }

  const provider: vscode.FileSystemProvider = {
    onDidChangeFile: changed.event,
    watch: () => vscode.Disposable.from(),
    stat: async (uri) => {
      const node = await lookup(uri)

      return {
        type: node.type,
        ctime: stamp,
        mtime: stamp,
        size: node.type === vscode.FileType.File ? encoder.encode(node.contents).byteLength : 0,
        permissions: vscode.FilePermission.Readonly
      }
    },
    readDirectory: async (uri) => {
      const node = await lookup(uri)

      if (node.type !== vscode.FileType.Directory) throw vscode.FileSystemError.FileNotADirectory(uri)

      return [...node.entries]
    },
    readFile: async (uri) => {
      const node = await lookup(uri)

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
      overviewEditor(cache),
      subscription,
      changed,
      comments.disposable
    ),
    comments
  }
}
