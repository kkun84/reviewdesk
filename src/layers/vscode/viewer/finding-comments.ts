import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { placeFindings, type PlacedFinding } from "../../../core/run-view.ts"
import { folderKeyOf } from "../workspace.ts"
import { anchorsOf, type Anchors } from "./anchors.ts"
import { parseDocumentUri, resolveLocation, SCHEME } from "./document-uri.ts"
import { createThread, toRange, updateThread, type FindingTarget } from "./finding-thread.ts"
import type { RunCache } from "./run-cache.ts"

const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

export interface FindingComments {
  readonly disposable: vscode.Disposable
  readonly targets: ReadonlyMap<vscode.CommentThread, FindingTarget>
  readonly prepare: (uri: vscode.Uri) => Promise<void>
  readonly reanchor: () => void
}

const THREAD_CHANGES_SENT_WITHIN_MS = 200

const settle = (): Promise<void> => Effect.runPromise(Effect.sleep(THREAD_CHANGES_SENT_WITHIN_MS))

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
  readonly created: boolean
}

const rangeDecoration = (): vscode.TextEditorDecorationType =>
  vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
    borderColor: new vscode.ThemeColor("editorWarning.foreground"),
    borderStyle: "none none dotted none",
    borderWidth: "1px"
  })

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
  let created = false

  for (const placed of placedOf(found.run, found.artifact)) {
    const kept = previous.get(placed.finding.guid)
    const anchor = anchors?.get(placed.finding.guid) ?? kept?.anchor
    const thread = kept?.thread ?? createThread(controller, uri, found.run, placed, anchor)

    if (kept === undefined) created = true
    else updateThread(thread, found.run, placed, anchor)

    targets.set(thread, { source: found.source, folder: found.folder, guid: placed.finding.guid, run: found.run })
    next.set(placed.finding.guid, shownThread(thread, placed, anchor))
  }

  for (const [guid, { thread }] of previous) {
    if (next.has(guid)) continue

    targets.delete(thread)
    thread.dispose()
  }

  return { next, created }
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

export const findingComments = (cache: RunCache): FindingComments => {
  const controller = vscode.comments.createCommentController("swarmReview", vscode.l10n.t("Swarm Review"))
  const threads = new Map<string, Map<string, ShownThread>>()
  const targets = new Map<vscode.CommentThread, FindingTarget>()

  const decoration = rangeDecoration()

  const located = (uri: vscode.Uri): Located | undefined => locate(cache, uri)

  const hide = (uri: vscode.Uri): void => {
    for (const { thread } of threads.get(uri.toString())?.values() ?? []) {
      targets.delete(thread)
      thread.dispose()
    }

    threads.delete(uri.toString())
  }

  const sync = (uri: vscode.Uri, anchors?: Anchors): boolean => {
    const found = located(uri)

    if (found === undefined) {
      hide(uri)

      return false
    }

    const { next, created } = syncThreads(controller, uri, found, threads.get(uri.toString()) ?? new Map(), targets, anchors)
    threads.set(uri.toString(), next)

    return created
  }

  const anchor = async (uri: vscode.Uri): Promise<void> => {
    const found = located(uri)

    if (found === undefined) return

    const anchors = await anchorsOf(found.folder, found.run)

    if (located(uri)?.run === found.run) sync(uri, anchors)
  }

  const prepare = async (uri: vscode.Uri): Promise<void> => {
    const found = located(uri)

    if (found === undefined || !missingThreads(found, threads.get(uri.toString()))) {
      sync(uri)

      return
    }

    const anchors = await anchorsOf(found.folder, found.run)

    if (located(uri)?.run !== found.run) return prepare(uri)

    if (sync(uri, anchors)) await settle()
  }

  const reanchor = (): void => {
    for (const document of vscode.workspace.textDocuments) void anchor(document.uri)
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

  const show = (uri: vscode.Uri): void => {
    void prepare(uri)
  }

  const refresh = (): void => {
    const open = new Set(vscode.workspace.textDocuments.map((document) => document.uri.toString()))

    for (const uri of threads.keys()) {
      if (!open.has(uri)) hide(vscode.Uri.parse(uri))
    }

    for (const document of vscode.workspace.textDocuments) show(document.uri)

    decorate()
  }

  const disposable = vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument((document) => {
      show(document.uri)
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      hide(document.uri)
    }),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    cache.onDidChange(refresh),
    controller,
    decoration
  )

  refresh()

  return { disposable, targets, prepare, reanchor }
}
