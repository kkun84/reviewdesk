import * as vscode from "vscode"
import type { Finding, ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, placeFindings, type PlacedFinding, type TextRange } from "../../../core/run-view.ts"
import type { RunEntry } from "../../../services/history.ts"
import { parseDocumentUri, resolveLocation, runLocations, SCHEME, type DocumentRef } from "./document-uri.ts"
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

export const reviewDocuments = (cache: RunCache): vscode.Disposable => {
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
    readFile: (uri) => {
      const node = lookup(uri)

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
    subscription,
    changed
  )
}

const placedOf = (run: ReviewRun, artifact: number | null): ReadonlyArray<PlacedFinding> =>
  artifact === null ? [] : placeFindings(run, artifact)

const toRange = (range: TextRange): vscode.Range =>
  new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter)

const levelLabel = (finding: Finding): string =>
  ({ error: vscode.l10n.t("Error"), warning: vscode.l10n.t("Warning"), note: vscode.l10n.t("Note") })[finding.level]

const createThread = (
  controller: vscode.CommentController,
  document: vscode.TextDocument,
  run: ReviewRun,
  placed: PlacedFinding
): vscode.CommentThread => {
  const { finding, criterion, range, outOfRange } = placed

  const body = new vscode.MarkdownString().appendText(
    outOfRange
      ? `${vscode.l10n.t("(The recorded position is outside this file: line {0})", finding.region.startLine)}\n\n${finding.message}`
      : finding.message
  )

  const comment: vscode.Comment = {
    author: { name: run.tool.name },
    body,
    mode: vscode.CommentMode.Preview,
    label: levelLabel(finding),
    timestamp: new Date(run.endTime)
  }

  const thread = controller.createCommentThread(document.uri, toRange(range), [comment])
  thread.canReply = false
  thread.label = criterion
  thread.collapsibleState = vscode.CommentThreadCollapsibleState.Expanded

  return thread
}

export const findingComments = (cache: RunCache): vscode.Disposable => {
  const controller = vscode.comments.createCommentController("swarmReview", vscode.l10n.t("Swarm Review"))
  const threads = new Map<string, { readonly key: string; readonly threads: ReadonlyArray<vscode.CommentThread> }>()

  const decoration = vscode.window.createTextEditorDecorationType({
    backgroundColor: new vscode.ThemeColor("editor.rangeHighlightBackground"),
    borderColor: new vscode.ThemeColor("editorWarning.foreground"),
    borderStyle: "none none dotted none",
    borderWidth: "1px"
  })

  const located = (document: vscode.TextDocument): { readonly artifact: number | null; readonly run: ReviewRun } | undefined => {
    const ref = parseDocumentUri(document.uri)
    const run = ref?.kind === "file" ? cache.run(ref.folder, ref.id) : undefined
    const artifact = run === undefined || ref?.kind !== "file" ? undefined : resolveLocation(run, ref)

    return run === undefined || artifact === undefined ? undefined : { artifact, run }
  }

  const hide = (document: vscode.TextDocument): void => {
    for (const thread of threads.get(document.uri.toString())?.threads ?? []) {
      thread.dispose()
    }

    threads.delete(document.uri.toString())
  }

  const show = (document: vscode.TextDocument): void => {
    const found = located(document)
    const shown = threads.get(document.uri.toString())

    if (found !== undefined && shown?.key === found.run.endTime) {
      return
    }

    hide(document)

    if (found === undefined) {
      return
    }

    threads.set(document.uri.toString(), {
      key: found.run.endTime,
      threads: placedOf(found.run, found.artifact).map((placed) => createThread(controller, document, found.run, placed))
    })
  }

  const decorate = (): void => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.scheme !== SCHEME) {
        continue
      }

      const found = located(editor.document)
      editor.setDecorations(
        decoration,
        found === undefined ? [] : placedOf(found.run, found.artifact).map((placed) => toRange(placed.range))
      )
    }
  }

  const refresh = (): void => {
    for (const document of vscode.workspace.textDocuments) {
      show(document)
    }

    decorate()
  }

  const disposable = vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument(show),
    vscode.workspace.onDidCloseTextDocument(hide),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    cache.onDidChange(refresh),
    controller,
    decoration
  )

  refresh()

  return disposable
}
