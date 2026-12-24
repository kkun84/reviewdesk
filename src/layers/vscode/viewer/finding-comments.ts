import * as vscode from "vscode"
import { Effect, Semaphore } from "effect"
import type { Changes } from "../../../services/changes.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { InvalidCommandArguments } from "../command-errors.ts"
import type { Report, Runner } from "../index.ts"
import { anchorsOf } from "./anchors.ts"
import { documentThreads, type DocumentThreads, type Step, type ThreadArgument } from "./document-threads.ts"
import { rangeDecorations, revealThread, type FindingTarget } from "./finding-thread.ts"
import { isCurrentFileChanged, isReviewed, placedIn, reviewedFileAt, reviewedUris } from "./reviewed-file.ts"

const THREAD_CHANGES_SENT_WITHIN = "130 millis"

export interface FindingComments {
  readonly disposable: vscode.Disposable
  readonly targetOf: (argument: ThreadArgument) => Effect.Effect<FindingTarget, InvalidCommandArguments>
  readonly revealNeighbor: (argument: ThreadArgument, step: Step) => Effect.Effect<void, InvalidCommandArguments>
  readonly prepare: (uri: vscode.Uri) => Promise<void>
  readonly reanchor: (changes: Changes) => ReturnType<Report>
}

interface OpenedDocument {
  readonly turn: Semaphore.Semaphore
  readonly threads: DocumentThreads
}

const commentController = (): vscode.CommentController => {
  const controller = vscode.comments.createCommentController("reviewdesk", vscode.l10n.t("Reviewdesk"))
  controller.options = { placeHolder: vscode.l10n.t("Write a reply. To close as not planned, write the reason.") }

  return controller
}

const decorateVisible = (store: RunStore, ranges: ReturnType<typeof rangeDecorations>): void => {
  for (const editor of vscode.window.visibleTextEditors) {
    if (!isReviewed(editor.document)) continue

    const reviewed = reviewedFileAt(store, editor.document.uri)
    ranges.show(editor, reviewed === undefined ? [] : placedIn(reviewed))
  }
}

const findShown = <A>(
  documents: ReadonlyMap<string, OpenedDocument>,
  find: (threads: DocumentThreads) => A | undefined
): Effect.Effect<A, InvalidCommandArguments> =>
  Effect.suspend(() => {
    const found = Array.from(documents.values(), ({ threads }) => find(threads)).find((candidate) => candidate !== undefined)

    return found === undefined ? Effect.fail(new InvalidCommandArguments({ detail: "not a finding thread" })) : Effect.succeed(found)
  })

export const findingComments = (store: RunStore, { run, start }: Runner, report: Report): FindingComments => {
  const controller = commentController()
  const documents = new Map<string, OpenedDocument>()
  const ranges = rangeDecorations()

  const inTurn = (uri: vscode.Uri, use: (threads: DocumentThreads) => Effect.Effect<void>): Effect.Effect<void> =>
    Effect.suspend(() => {
      const key = uri.toString()
      const { turn, threads } = documents.get(key) ?? { turn: Semaphore.makeUnsafe(1), threads: documentThreads(controller, uri) }
      documents.set(key, { turn, threads })

      return Semaphore.withPermit(turn, use(threads))
    })

  const show = (uri: vscode.Uri, moved = false): Effect.Effect<void> =>
    inTurn(uri, (threads) =>
      Effect.gen(function* () {
        const reviewed = reviewedFileAt(store, uri)

        if (reviewed === undefined) {
          threads.hide()

          return
        }

        if (reviewed.run === threads.shown() && !moved) return

        const anchors = moved || !threads.hasAll(reviewed) ? yield* anchorsOf(reviewed.folder, reviewed.run, reviewed.artifact) : new Map()
        const { expanded } = threads.show(reviewed, anchors)

        if (expanded) yield* Effect.sleep(THREAD_CHANGES_SENT_WITHIN)
      })
    )

  const hide = (uri: vscode.Uri): Effect.Effect<void> =>
    inTurn(uri, (threads) =>
      Effect.sync(() => {
        threads.hide()
      })
    )

  const reanchor = (changes: Changes): Effect.Effect<void> =>
    Effect.suspend(() => {
      const moved = reviewedUris().filter((uri) => {
        const reviewed = reviewedFileAt(store, uri)

        return reviewed !== undefined && isCurrentFileChanged(reviewed, changes)
      })

      return Effect.forEach(moved, (uri) => show(uri, true), { concurrency: "unbounded", discard: true })
    })

  const decorate = (): void => {
    decorateVisible(store, ranges)
  }

  const refresh = (): void => {
    const uris = reviewedUris()
    const open = new Set(uris.map((uri) => uri.toString()))

    for (const uri of uris) start(report(show(uri)))

    for (const [key, { threads }] of documents) {
      if (threads.shown() !== undefined && !open.has(key)) start(report(hide(vscode.Uri.parse(key))))
    }

    decorate()
  }

  const disposable = vscode.Disposable.from(
    vscode.workspace.onDidOpenTextDocument((document) => {
      if (isReviewed(document)) start(report(show(document.uri)))
    }),
    vscode.workspace.onDidCloseTextDocument((document) => {
      if (isReviewed(document)) start(report(hide(document.uri)))
    }),
    vscode.window.onDidChangeVisibleTextEditors(decorate),
    store.onDidChange(refresh),
    controller,
    ranges.disposable
  )

  refresh()

  return {
    disposable,
    targetOf: (argument) => findShown(documents, (threads) => threads.targetOf(argument)),
    revealNeighbor: (argument, step) =>
      Effect.map(
        findShown(documents, (threads) => threads.neighborOf(argument, step)),
        revealThread
      ),
    prepare: (uri) => run(report(show(uri))),
    reanchor: (changes) => report(reanchor(changes))
  }
}
