import type * as vscode from "vscode"
import type { Anchor } from "../../../core/anchor.ts"
import type { Reply } from "../../../core/finding-response.ts"
import type { HistoryView } from "../../../core/reply-history.ts"
import { stateOf, type ReviewRun } from "../../../core/review-run.ts"
import { numberFindings, type PlacedFinding } from "../../../core/run-view.ts"
import type { Anchors } from "./anchors.ts"
import { createThread, replyOf, showHistory, stopEditing, updateThread, type FindingTarget } from "./finding-thread.ts"
import { placedIn, type ReviewedFile } from "./reviewed-file.ts"

interface ShownThread {
  readonly thread: vscode.CommentThread
  readonly target: FindingTarget
  readonly placed: PlacedFinding
  readonly anchor: Anchor | undefined
}

export interface ShownReply {
  readonly thread: vscode.CommentThread
  readonly comment: vscode.Comment
  readonly reply: Reply
  readonly target: FindingTarget
}

export interface ThreadArgument {
  readonly thread: unknown
}

export interface CommentArgument {
  readonly comment: unknown
}

export interface DocumentThreads {
  readonly shown: () => ReviewRun | undefined
  readonly hasAll: (reviewed: ReviewedFile) => boolean
  readonly targetOf: (argument: ThreadArgument) => FindingTarget | undefined
  readonly replyAt: (argument: CommentArgument) => ShownReply | undefined
  readonly showHistory: (id: string, view: HistoryView) => void
  readonly stopEditing: (thread: vscode.CommentThread, comment: vscode.Comment) => void
  readonly threadOf: (argument: ThreadArgument) => vscode.CommentThread | undefined
  readonly show: (reviewed: ReviewedFile, anchors: Anchors) => { readonly expanded: boolean }
  readonly hide: () => void
}

export const documentThreads = (controller: vscode.CommentController, uri: vscode.Uri): DocumentThreads => {
  let threads: ReadonlyMap<string, ShownThread> = new Map()
  let shown: ReviewRun | undefined

  const replace = (next: ReadonlyMap<string, ShownThread>, run?: ReviewRun): void => {
    for (const [guid, { thread }] of threads) {
      if (!next.has(guid)) thread.dispose()
    }

    threads = next
    shown = run
  }

  const find = ({ thread }: ThreadArgument): ShownThread | undefined =>
    [...threads.values()].find((candidate) => candidate.thread === thread)

  return {
    shown: () => shown,
    hasAll: (reviewed) => placedIn(reviewed).every(({ finding }) => threads.has(finding.guid)),
    targetOf: (argument) => find(argument)?.target,
    threadOf: (argument) => find(argument)?.thread,
    replyAt: (argument) =>
      [...threads.values()]
        .flatMap(({ thread, target }) => thread.comments.map((comment) => ({ thread, comment, reply: replyOf(comment), target })))
        .flatMap(({ reply, ...shownAt }) => (reply === undefined || shownAt.comment !== argument.comment ? [] : [{ ...shownAt, reply }]))
        .at(0),
    showHistory: (id, view) => {
      for (const { thread } of threads.values()) showHistory(thread, id, view)
    },
    stopEditing: (thread, comment) => {
      const found = find({ thread })

      if (found !== undefined) stopEditing(thread, comment, found.target.run, found.placed)
    },
    show: (reviewed, anchors) => {
      const { run, source, folder } = reviewed
      const next = new Map<string, ShownThread>()
      let expanded = false

      for (const numbered of numberFindings(placedIn(reviewed))) {
        const { finding } = numbered.placed
        const { guid } = finding
        const kept = threads.get(guid)
        const anchor = anchors.get(guid) ?? kept?.anchor
        const thread = kept?.thread ?? createThread(controller, uri, run, numbered, anchor)

        if (kept === undefined) expanded ||= stateOf(finding) === "open"
        else updateThread(thread, run, numbered, anchor)

        next.set(guid, { thread, target: { source, folder, guid, run }, placed: numbered.placed, anchor })
      }

      replace(next, run)

      return { expanded }
    },
    hide: () => {
      replace(new Map())
    }
  }
}
