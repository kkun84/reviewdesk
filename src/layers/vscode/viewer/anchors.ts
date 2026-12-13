import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import { findingViews } from "../../../core/replies.ts"
import type { ReviewRun } from "../../../core/review-run.ts"
import { currentFiles } from "../../../services/result-file.ts"
import { inFolder } from "../workspace.ts"
import type { FindingTarget } from "./finding-thread.ts"

export type Anchors = ReadonlyMap<string, Anchor>

const unknown = (): Effect.Effect<Anchors> => Effect.succeed(new Map())

export const anchorsOf = (folder: string, run: ReviewRun): Promise<Anchors> =>
  Effect.runPromise(
    inFolder(folder)(currentFiles(run)).pipe(
      Effect.map(
        (currents): Anchors =>
          new Map(findingViews(run, currents).flatMap((view) => (view.anchor === undefined ? [] : [[view.guid, view.anchor] as const])))
      ),
      Effect.catchTags({ NoWorkspaceFolder: unknown, FileAccessFailed: unknown })
    )
  )

export interface CurrentPlace {
  readonly uri: vscode.Uri
  readonly line: number
}

export const currentPlace = (target: FindingTarget) =>
  inFolder(target.folder)(currentFiles(target.run)).pipe(
    Effect.map((currents): CurrentPlace | undefined => {
      const view = findingViews(target.run, currents).find((candidate) => candidate.guid === target.guid)

      if (view?.workspaceFile === undefined || view.anchor === undefined || view.anchor.kind === "deleted") return undefined

      return {
        uri: vscode.Uri.joinPath(vscode.Uri.parse(target.folder), view.workspaceFile),
        line: (view.anchor.kind === "current" ? view.anchor.startLine : view.startLine) - 1
      }
    })
  )
