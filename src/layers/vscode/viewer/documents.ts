import * as vscode from "vscode"
import { Effect } from "effect"
import type { ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, placeFindings, type PlacedFinding } from "../../../core/run-view.ts"
import type { RunEntry } from "../../../services/history.ts"
import { parseDocumentUri, resolveLocation, runLocations, SCHEME, type DocumentRef } from "./document-uri.ts"
import { createThread, toRange, updateThread, type FindingTarget } from "./finding-thread.ts"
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

export const reviewDocuments = (cache: RunCache, comments: Pick<FindingComments, "prepare">): vscode.Disposable => {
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

  return vscode.Disposable.from(
    vscode.workspace.registerFileSystemProvider(SCHEME, provider, { isCaseSensitive: true, isReadonly: true }),
    subscription,
    changed
  )
}

const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

export interface FindingComments {
  readonly disposable: vscode.Disposable
  readonly targets: ReadonlyMap<vscode.CommentThread, FindingTarget>
  readonly prepare: (uri: vscode.Uri) => Promise<void>
}

const THREAD_CHANGES_SENT_WITHIN_MS = 200

const settle = (): Promise<void> => Effect.runPromise(Effect.sleep(THREAD_CHANGES_SENT_WITHIN_MS))

interface Located {
  readonly artifact: number | null
  readonly folder: string
  readonly file: string
  readonly run: ReviewRun
}

interface SyncedThreads {
  readonly next: ReadonlyMap<string, vscode.CommentThread>
  readonly created: boolean
}

const syncThreads = (
  controller: vscode.CommentController,
  uri: vscode.Uri,
  found: Located,
  shown: ReadonlyMap<string, vscode.CommentThread>,
  targets: Map<vscode.CommentThread, FindingTarget>
): SyncedThreads => {
  const next = new Map<string, vscode.CommentThread>()
  let created = false

  for (const placed of placedOf(found.run, found.artifact)) {
    const existing = shown.get(placed.finding.guid)
    const thread = existing ?? createThread(controller, uri, found.run, placed)

    if (existing === undefined) created = true
    else updateThread(existing, found.run, placed)

    targets.set(thread, { folder: found.folder, file: found.file, guid: placed.finding.guid })
    next.set(placed.finding.guid, thread)
  }

  for (const [guid, thread] of shown) {
    if (next.has(guid)) continue

    targets.delete(thread)
    thread.dispose()
  }

  return { next, created }
}

export const findingComments = (cache: RunCache): FindingComments => {
  const controller = vscode.comments.createCommentController("swarmReview", vscode.l10n.t("Swarm Review"))
  const threads = new Map<string, ReadonlyMap<string, vscode.CommentThread>>()
  const targets = new Map<vscode.CommentThread, FindingTarget>()

  const decoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
    borderColor: new vscode.ThemeColor("editorWarning.foreground"),
    borderStyle: "none none dotted none",
    borderWidth: "1px"
  })

  const located = (uri: vscode.Uri): Located | undefined => {
    const ref = parseDocumentUri(uri)
    const entry = ref?.kind === "file" ? cache.entry(ref.folder, ref.id) : undefined

    if (ref?.kind !== "file" || entry?.status !== "complete") return undefined

    const artifact = resolveLocation(entry.run, ref)

    return artifact === undefined ? undefined : { artifact, folder: ref.folder, file: entry.file, run: entry.run }
  }

  const hide = (uri: vscode.Uri): void => {
    for (const thread of threads.get(uri.toString())?.values() ?? []) {
      targets.delete(thread)
      thread.dispose()
    }

    threads.delete(uri.toString())
  }

  const sync = (uri: vscode.Uri): boolean => {
    const found = located(uri)

    if (found === undefined) {
      hide(uri)

      return false
    }

    const { next, created } = syncThreads(controller, uri, found, threads.get(uri.toString()) ?? new Map(), targets)
    threads.set(uri.toString(), next)

    return created
  }

  const prepare = async (uri: vscode.Uri): Promise<void> => {
    if (sync(uri)) await settle()
  }

  const decorate = (): void => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.scheme !== SCHEME) {
        continue
      }

      const found = located(editor.document.uri)
      editor.setDecorations(
        decoration,
        found === undefined ? [] : placedOf(found.run, found.artifact).map((placed) => toRange(placed.range))
      )
    }
  }

  const refresh = (): void => {
    const open = new Set(vscode.workspace.textDocuments.map((document) => document.uri.toString()))

    for (const uri of threads.keys()) {
      if (!open.has(uri)) hide(vscode.Uri.parse(uri))
    }

    for (const document of vscode.workspace.textDocuments) {
      sync(document.uri)
    }

    decorate()
  }

  const disposable = vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument((document) => sync(document.uri)),
    vscode.workspace.onDidCloseTextDocument((document) => {
      hide(document.uri)
    }),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    cache.onDidChange(refresh),
    controller,
    decoration
  )

  refresh()

  return { disposable, targets, prepare }
}
