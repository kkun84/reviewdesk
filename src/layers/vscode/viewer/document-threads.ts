import type * as vscode from "vscode"
import type { Anchor } from "../../../core/anchor.ts"
import { stateOf, type ReviewRun } from "../../../core/review-run.ts"
import { numberFindings } from "../../../core/run-view.ts"
import type { Anchors } from "./anchors.ts"
import { createThread, updateThread, type FindingTarget } from "./finding-thread.ts"
import { placedIn, type ReviewedFile } from "./reviewed-file.ts"

interface ShownThread {
  readonly thread: vscode.CommentThread
  readonly target: FindingTarget
  readonly anchor: Anchor | undefined
}

export interface ThreadArgument {
  readonly thread: unknown
}

export type Step = 1 | -1

export interface DocumentThreads {
  readonly shown: () => ReviewRun | undefined
  readonly hasAll: (reviewed: ReviewedFile) => boolean
  readonly targetOf: (argument: ThreadArgument) => FindingTarget | undefined
  readonly neighborOf: (argument: ThreadArgument, step: Step) => vscode.CommentThread | undefined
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

  return {
    shown: () => shown,
    hasAll: (reviewed) => placedIn(reviewed).every(({ finding }) => threads.has(finding.guid)),
    targetOf: ({ thread }) => [...threads.values()].find((candidate) => candidate.thread === thread)?.target,
    neighborOf: ({ thread }, step) => {
      const all = [...threads.values()]
      const at = all.findIndex((candidate) => candidate.thread === thread)

      return at === -1 ? undefined : all.at((at + step) % all.length)?.thread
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

        next.set(guid, { thread, target: { source, folder, guid, run }, anchor })
      }

      replace(next, run)

      return { expanded }
    },
    hide: () => {
      replace(new Map())
    }
  }
}
