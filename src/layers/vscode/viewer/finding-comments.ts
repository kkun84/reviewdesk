import * as vscode from "vscode"
import { Effect, Semaphore } from "effect"
import type { Changes } from "../../../services/changes.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { InvalidCommandArguments } from "../command-errors.ts"
import type { Report, Runner } from "../index.ts"
import { anchorsOf } from "./anchors.ts"
import { documentThreads, type CommentArgument, type DocumentThreads, type ShownReply, type ThreadArgument } from "./document-threads.ts"
import { moveFrom, rangeDecorations, type FindingTarget, type Move } from "./finding-thread.ts"
import { isCurrentFileChanged, isReviewed, placedIn, reviewedFileAt, reviewedUris } from "./reviewed-file.ts"

const THREAD_CHANGES_SENT_WITHIN = "130 millis"

export interface FindingComments {
  readonly disposable: vscode.Disposable
  readonly targetOf: (argument: ThreadArgument) => Effect.Effect<FindingTarget, InvalidCommandArguments>
  readonly replyAt: (argument: CommentArgument) => Effect.Effect<ShownReply, InvalidCommandArguments>
  readonly showHistory: (...shown: Parameters<DocumentThreads["showHistory"]>) => Effect.Effect<void>
  readonly stopEditing: (shown: ShownReply) => Effect.Effect<void>
  readonly move: (argument: ThreadArgument, move: Move) => Effect.Effect<void, InvalidCommandArguments>
  readonly prepare: (uri: vscode.Uri) => Promise<void>
  readonly hiddenDuring: (uri: vscode.Uri, work: Effect.Effect<void>) => Effect.Effect<void>
  readonly reanchor: (changes: Changes) => ReturnType<Report>
}

interface OpenedDocument {
  readonly turn: Semaphore.Semaphore
  readonly threads: DocumentThreads
}

const decorateVisible = (store: RunStore, ranges: ReturnType<typeof rangeDecorations>): void => {
  for (const editor of vscode.window.visibleTextEditors) {
    if (!isReviewed(editor.document)) continue

    const reviewed = reviewedFileAt(store, editor.document.uri)
    ranges.show(editor, reviewed === undefined ? [] : placedIn(reviewed))
  }
}

const openedDocuments = (controller: vscode.CommentController) => {
  const documents = new Map<string, OpenedDocument>()

  const inTurn = (uri: vscode.Uri, use: (threads: DocumentThreads) => Effect.Effect<void>): Effect.Effect<void> =>
    Effect.suspend(() => {
      const key = uri.toString()
      const { turn, threads } = documents.get(key) ?? { turn: Semaphore.makeUnsafe(1), threads: documentThreads(controller, uri) }
      documents.set(key, { turn, threads })

      return Semaphore.withPermit(turn, use(threads))
    })

  const change = (uri: vscode.Uri, use: (threads: DocumentThreads) => void): Effect.Effect<void> =>
    inTurn(uri, (threads) =>
      Effect.sync(() => {
        use(threads)
      })
    )

  const found = <A>(find: (threads: DocumentThreads) => A | undefined, detail: string): Effect.Effect<A, InvalidCommandArguments> =>
    Effect.suspend(() => {
      const first = Array.from(documents.values(), ({ threads }) => find(threads)).find((candidate) => candidate !== undefined)

      return first === undefined ? Effect.fail(new InvalidCommandArguments({ detail })) : Effect.succeed(first)
    })

  return { documents, inTurn, change, found }
}

export const findingComments = (store: RunStore, { run, start }: Runner, report: Report): FindingComments => {
  const controller = vscode.comments.createCommentController("reviewdesk", vscode.l10n.t("Reviewdesk"))
  const { documents, inTurn, change, found } = openedDocuments(controller)
  const ranges = rangeDecorations()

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
    change(uri, (threads) => {
      threads.hide()
    })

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
    targetOf: (argument) => found((threads) => threads.targetOf(argument), "not a finding thread"),
    move: (argument, move) =>
      Effect.flatMap(
        found((threads) => threads.threadOf(argument), "not a finding thread"),
        (thread) => moveFrom(thread, move)
      ),
    replyAt: (argument) => found((threads) => threads.replyAt(argument), "not a reply"),
    showHistory: (id, view) =>
      Effect.sync(() => {
        for (const { threads } of documents.values()) threads.showHistory(id, view)
      }),
    stopEditing: ({ thread, comment }) =>
      Effect.andThen(
        show(thread.uri),
        change(thread.uri, (threads) => {
          threads.stopEditing(thread, comment)
        })
      ),
    prepare: (uri) => run(report(show(uri))),
    hiddenDuring: (uri, work) => Effect.andThen(hide(uri), Effect.ensuring(work, Effect.andThen(hide(uri), show(uri)))),
    reanchor: (changes) => report(reanchor(changes))
  }
}
