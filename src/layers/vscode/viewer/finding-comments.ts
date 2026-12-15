import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import { stateOf, type ReviewRun } from "../../../core/review-run.ts"
import { placeFindings, type PlacedFinding } from "../../../core/run-view.ts"
import { folderKeyOf } from "../workspace.ts"
import { anchorsOf, workspaceUriOf, type Anchors } from "./anchors.ts"
import { parseDocumentUri, resolveLocation, SCHEME } from "./document-uri.ts"
import { createThread, rangeDecorations, updateThread, type FindingTarget } from "./finding-thread.ts"
import type { RunCache } from "./run-cache.ts"

const placedCache = new WeakMap<ReviewRun, Map<number, ReadonlyArray<PlacedFinding>>>()

const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> => {
  if (artifact === null) return []

  let byArtifact = placedCache.get(run)

  if (byArtifact === undefined) {
    byArtifact = new Map()
    placedCache.set(run, byArtifact)
  }

  const cached = byArtifact.get(artifact)

  if (cached !== undefined) return cached

  const placed = placeFindings(run, artifact)
  byArtifact.set(artifact, placed)

  return placed
}

export interface FindingComments {
  readonly disposable: vscode.Disposable
  readonly targets: ReadonlyMap<vscode.CommentThread, FindingTarget>
  readonly prepare: (uri: vscode.Uri) => Promise<void>
  readonly reanchor: (changedUris: ReadonlySet<string>) => void
}

const THREAD_CHANGES_SENT_WITHIN_MS = 130

const settle = (): Promise<void> => Effect.runPromise(Effect.sleep(THREAD_CHANGES_SENT_WITHIN_MS))

const CASE_INSENSITIVE_FS = process.platform === "win32" || process.platform === "darwin"

const uriKey = (uri: string): string => {
  const parsed = vscode.Uri.parse(uri)
  const raw = `${parsed.scheme}://${parsed.authority}${parsed.path}`
  const trimmed = raw.endsWith("/") ? raw.slice(0, -1) : raw

  return CASE_INSENSITIVE_FS ? trimmed.toLowerCase() : trimmed
}

interface ShownThread {
  readonly thread: vscode.CommentThread
  readonly placed: PlacedFinding
  readonly anchor?: Anchor
}

interface Located {
  readonly artifact: number | null
  readonly source: string
  readonly folder: string | undefined
  readonly run: ReviewRun
}

interface SyncedThreads {
  readonly next: Map<string, ShownThread>
  readonly createdExpanded: boolean
}

const shownThread = (thread: vscode.CommentThread, placed: PlacedFinding, anchor?: Anchor): ShownThread =>
  anchor === undefined ? { thread, placed } : { thread, placed, anchor }

const syncThreads = (
  controller: vscode.CommentController,
  uri: vscode.Uri,
  found: Located,
  previous: ReadonlyMap<string, ShownThread>,
  targets: Map<vscode.CommentThread, FindingTarget>,
  anchors?: Anchors
): SyncedThreads => {
  const next = new Map<string, ShownThread>()
  let createdExpanded = false

  for (const placed of placedOf(found.run, found.artifact)) {
    const kept = previous.get(placed.finding.guid)
    const anchor = anchors?.get(placed.finding.guid) ?? kept?.anchor
    const thread = kept?.thread ?? createThread(controller, uri, found.run, placed, anchor)

    if (kept === undefined) {
      if (stateOf(placed.finding) === "open") createdExpanded = true
    } else {
      updateThread(thread, found.run, placed, anchor)
    }

    targets.set(thread, { source: found.source, folder: found.folder, guid: placed.finding.guid, run: found.run })
    next.set(placed.finding.guid, shownThread(thread, placed, anchor))
  }

  for (const [guid, { thread }] of previous) {
    if (next.has(guid)) continue

    targets.delete(thread)
    thread.dispose()
  }

  return { next, createdExpanded }
}

const missingThreads = (found: Located, shown: ReadonlyMap<string, ShownThread> | undefined): boolean =>
  placedOf(found.run, found.artifact).some((placed) => shown?.has(placed.finding.guid) !== true)

const locate = (cache: RunCache, uri: vscode.Uri): Located | undefined => {
  const ref = parseDocumentUri(uri)
  const run = ref?.kind === "file" ? cache.run(ref.source) : undefined

  if (ref?.kind !== "file" || run === undefined) return undefined

  const artifact = resolveLocation(run, ref)

  return artifact === undefined ? undefined : { artifact, source: ref.source, folder: folderKeyOf(ref.source), run }
}

const commentController = (): vscode.CommentController => {
  const controller = vscode.comments.createCommentController("swarmReview", vscode.l10n.t("Swarm Review"))
  controller.options = { placeHolder: vscode.l10n.t("Write a reply. To close as not planned, write the reason.") }

  return controller
}

const affectsFile = (targetUri: string, changedKeys: ReadonlySet<string>): boolean => {
  const target = uriKey(targetUri)

  if (changedKeys.has(target)) return true

  for (const changed of changedKeys) {
    if (target.startsWith(`${changed}/`)) return true
  }

  return false
}

const disposeThreads = (
  threads: Map<string, Map<string, ShownThread>>,
  targets: Map<vscode.CommentThread, FindingTarget>,
  uri: vscode.Uri
): void => {
  for (const { thread } of threads.get(uri.toString())?.values() ?? []) {
    targets.delete(thread)
    thread.dispose()
  }

  threads.delete(uri.toString())
}

const isOpenDocument = (key: string): boolean =>
  vscode.workspace.textDocuments.some((document) => document.uri.scheme === SCHEME && document.uri.toString() === key)

const matchingDocuments = (
  cache: RunCache,
  changedUris: ReadonlySet<string>
): ReadonlyArray<{ readonly uri: vscode.Uri; readonly found: Located }> => {
  const changedKeys = new Set([...changedUris].map((uri) => uriKey(uri)))
  const matched: Array<{ readonly uri: vscode.Uri; readonly found: Located }> = []

  for (const document of vscode.workspace.textDocuments) {
    if (document.uri.scheme !== SCHEME) continue

    const found = locate(cache, document.uri)

    if (found === undefined) continue

    const targetUri = workspaceUriOf(found.folder, found.run, found.artifact)

    if (targetUri !== undefined && affectsFile(targetUri, changedKeys)) matched.push({ uri: document.uri, found })
  }

  return matched
}

interface Preparing {
  readonly run: ReviewRun | undefined
  readonly promise: Promise<void>
}

const sharePrepare = (
  preparing: Map<string, Preparing>,
  key: string,
  run: ReviewRun | undefined,
  start: () => Promise<void>
): Promise<void> => {
  const inFlight = preparing.get(key)

  if (inFlight !== undefined && inFlight.run === run) return inFlight.promise

  const entry: Preparing = {
    run,
    promise: start().finally(() => {
      if (preparing.get(key) === entry) preparing.delete(key)
    })
  }

  preparing.set(key, entry)

  return entry.promise
}

const decorateVisible = (cache: RunCache, ranges: ReturnType<typeof rangeDecorations>): void => {
  for (const editor of vscode.window.visibleTextEditors) {
    if (editor.document.uri.scheme !== SCHEME) continue

    const found = locate(cache, editor.document.uri)
    ranges.show(editor, found === undefined ? [] : placedOf(found.run, found.artifact))
  }
}

interface VersionTracker {
  readonly bump: (key: string) => number
  readonly current: (key: string, version: number) => boolean
  readonly clear: (key: string) => void
}

const createVersionTracker = (): VersionTracker => {
  const versions = new Map<string, number>()
  let next = 0

  return {
    bump: (key) => {
      next += 1
      versions.set(key, next)

      return next
    },
    current: (key, version) => versions.get(key) === version,
    clear: (key) => {
      versions.delete(key)
    }
  }
}

const loadVersionedAnchors = async (
  versions: VersionTracker,
  key: string,
  found: Located
): Promise<{ readonly version: number; readonly anchors: Anchors } | undefined> => {
  const version = versions.bump(key)
  const anchors = await anchorsOf(found.folder, found.run, found.artifact)

  return versions.current(key, version) ? { version, anchors } : undefined
}

const anchorDocument = async (
  cache: RunCache,
  versions: VersionTracker,
  sync: (uri: vscode.Uri, anchors?: Anchors) => boolean,
  uri: vscode.Uri,
  found: Located
): Promise<void> => {
  const key = uri.toString()
  const loaded = await loadVersionedAnchors(versions, key, found)

  if (loaded === undefined || !isOpenDocument(key)) return

  const latest = locate(cache, uri)

  if (latest === undefined) return

  if (latest.run === found.run) {
    sync(uri, loaded.anchors)

    return
  }

  await anchorDocument(cache, versions, sync, uri, latest)
}

export const findingComments = (cache: RunCache): FindingComments => {
  const controller = commentController()
  const threads = new Map<string, Map<string, ShownThread>>()
  const targets = new Map<vscode.CommentThread, FindingTarget>()
  const versions = createVersionTracker()
  const preparing = new Map<string, Preparing>()
  const ranges = rangeDecorations()

  const hide = (uri: vscode.Uri): void => {
    const key = uri.toString()
    versions.clear(key)
    preparing.delete(key)
    disposeThreads(threads, targets, uri)
  }

  const sync = (uri: vscode.Uri, anchors?: Anchors): boolean => {
    const found = locate(cache, uri)

    if (found === undefined) {
      hide(uri)

      return false
    }

    const { next, createdExpanded } = syncThreads(controller, uri, found, threads.get(uri.toString()) ?? new Map(), targets, anchors)
    threads.set(uri.toString(), next)

    return createdExpanded
  }

  const runPrepare = async (uri: vscode.Uri): Promise<void> => {
    const key = uri.toString()
    const found = locate(cache, uri)

    if (found === undefined || !missingThreads(found, threads.get(key))) {
      sync(uri)

      return
    }

    const loaded = await loadVersionedAnchors(versions, key, found)

    if (loaded === undefined) return

    if (locate(cache, uri)?.run !== found.run) return runPrepare(uri)

    if (sync(uri, loaded.anchors)) {
      await settle()

      if (versions.current(key, loaded.version) && locate(cache, uri)?.run !== found.run) {
        return runPrepare(uri)
      }
    }
  }

  const prepare = (uri: vscode.Uri): Promise<void> =>
    sharePrepare(preparing, uri.toString(), locate(cache, uri)?.run, () => runPrepare(uri))

  const reanchor = (changedUris: ReadonlySet<string>): void => {
    for (const { uri, found } of matchingDocuments(cache, changedUris)) void anchorDocument(cache, versions, sync, uri, found)
  }

  const decorate = (): void => {
    decorateVisible(cache, ranges)
  }

  const refresh = (): void => {
    const open = new Set(vscode.workspace.textDocuments.map((document) => document.uri.toString()))

    for (const uri of threads.keys()) {
      if (!open.has(uri)) hide(vscode.Uri.parse(uri))
    }

    for (const document of vscode.workspace.textDocuments) {
      if (document.uri.scheme === SCHEME) void prepare(document.uri)
    }

    decorate()
  }

  const disposable = vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (document.uri.scheme === SCHEME) void prepare(document.uri)
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      if (document.uri.scheme === SCHEME) hide(document.uri)
    }),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    cache.onDidChange(refresh),
    controller,
    ranges.disposable
  )

  refresh()

  return { disposable, targets, prepare, reanchor }
}
