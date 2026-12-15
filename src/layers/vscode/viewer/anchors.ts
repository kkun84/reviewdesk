import * as vscode from "vscode"
import { Effect } from "effect"
import type { Anchor } from "../../../core/anchor.ts"
import type { Fix } from "../../../core/fix.ts"
import { findingViews } from "../../../core/replies.ts"
import { lineSpan, type LineSpan, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import { currentFiles } from "../../../services/result-file.ts"
import { inFolder } from "../workspace.ts"
import type { FindingTarget } from "./finding-thread.ts"

export type Anchors = ReadonlyMap<string, Anchor>

const unknown = (): Effect.Effect<Anchors> => Effect.succeed(new Map())

export const anchorsOf = (folder: string | undefined, run: ReviewRun): Promise<Anchors> =>
  folder === undefined
    ? Promise.resolve(new Map())
    : Effect.runPromise(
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

      if (target.folder === undefined || view?.workspaceFile === undefined || view.anchor === undefined || view.anchor.kind === "deleted") {
        return undefined
      }

      return {
        uri: vscode.Uri.joinPath(vscode.Uri.parse(target.folder), view.workspaceFile),
        line: (view.anchor.kind === "current" ? view.anchor.startLine : view.startLine) - 1
      }
    })
  )

export interface FixPlace {
  readonly uri: vscode.Uri
  readonly file: string
  readonly snapshot: string
  readonly span: LineSpan
  readonly fix: Fix
}

export const fixPlace = (target: FindingTarget): FixPlace | undefined => {
  const { folder } = target

  if (folder === undefined) return undefined

  const finding = target.run.findings.find((candidate) => candidate.guid === target.guid)
  const file = findingViews(target.run).find((view) => view.guid === target.guid)?.workspaceFile

  return finding?.fix === undefined || file === undefined
    ? undefined
    : {
        uri: vscode.Uri.joinPath(vscode.Uri.parse(folder), file),
        file,
        snapshot: artifactContents(target.run, finding.artifactIndex),
        span: lineSpan(finding.region),
        fix: finding.fix
      }
}
