import * as vscode from "vscode"
import type { Finding, ReviewRun } from "../../../core/review-run.ts"
import { artifactContents, placeFindings, type PlacedFinding, type TextRange } from "../../../core/run-view.ts"
import type { RunCache } from "./run-cache.ts"
import { parseArtifactUri, parseDocumentUri, SCHEME, type ArtifactRef, type DocumentRef } from "./document-uri.ts"
import { overviewMarkdown } from "./run-overview.ts"

const contentsOf = (cache: RunCache, ref: DocumentRef): string => {
  if (ref.kind === "overview") {
    return overviewMarkdown(ref, cache.entry(ref.folder, ref.file))
  }

  const run = cache.run(ref.folder, ref.file)

  return run === undefined ? "" : artifactContents(run, ref.artifact)
}

export const reviewDocuments = (cache: RunCache): vscode.Disposable => {
  const changed = new vscode.EventEmitter<vscode.Uri>()

  const subscription = cache.onDidChange(() => {
    for (const document of vscode.workspace.textDocuments) {
      if (document.uri.scheme === SCHEME) changed.fire(document.uri)
    }
  })

  const provider: vscode.TextDocumentContentProvider = {
    onDidChange: changed.event,
    provideTextDocumentContent: (uri) => {
      const ref = parseDocumentUri(uri)

      if (ref === undefined) {
        throw new Error(`Not a swarm-review URI: ${uri.toString()}`)
      }

      return contentsOf(cache, ref)
    }
  }

  return vscode.Disposable.from(vscode.workspace.registerTextDocumentContentProvider(SCHEME, provider), subscription, changed)
}

const placedOf = (run: ReviewRun, ref: ArtifactRef): ReadonlyArray<PlacedFinding> =>
  ref.artifact === null ? [] : placeFindings(run, ref.artifact)

const toRange = (range: TextRange): vscode.Range =>
  new vscode.Range(range.startLine, range.startCharacter, range.endLine, range.endCharacter)

const levelLabel = (finding: Finding): string =>
  ({ error: vscode.l10n.t("Error"), warning: vscode.l10n.t("Warning"), note: vscode.l10n.t("Note") })[finding.level]

const createThread = (
  controller: vscode.CommentController,
  document: vscode.TextDocument,
  toolName: string,
  placed: PlacedFinding
): vscode.CommentThread => {
  const { finding, criterion, range, outOfRange } = placed

  const body = new vscode.MarkdownString().appendText(
    outOfRange
      ? `${vscode.l10n.t("(The recorded position is outside this file: line {0})", finding.region.startLine)}\n\n${finding.message}`
      : finding.message
  )

  const comment: vscode.Comment = {
    author: { name: toolName },
    body,
    mode: vscode.CommentMode.Preview,
    label: levelLabel(finding)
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

  const located = (document: vscode.TextDocument): { readonly ref: ArtifactRef; readonly run: ReviewRun } | undefined => {
    const ref = parseArtifactUri(document.uri)
    const run = ref === undefined ? undefined : cache.run(ref.folder, ref.file)

    return ref === undefined || run === undefined ? undefined : { ref, run }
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
      threads: placedOf(found.run, found.ref).map((placed) => createThread(controller, document, found.run.tool.name, placed))
    })
  }

  const decorate = (): void => {
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document.uri.scheme !== SCHEME) {
        continue
      }

      const found = located(editor.document)
      editor.setDecorations(decoration, found === undefined ? [] : placedOf(found.run, found.ref).map((placed) => toRange(placed.range)))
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
