import * as vscode from "vscode"
import { Effect } from "effect"
import { createAnchor, type Anchor } from "../../../core/anchor.ts"
import { fixAnchor, fixAnchorWith, type Fix } from "../../../core/fix.ts"
import { workspaceFileOf } from "../../../core/replies.ts"
import { lineSpan, type LineSpan, type ReviewRun } from "../../../core/review-run.ts"
import { artifactContents } from "../../../core/run-view.ts"
import { readCurrentFile } from "../../../services/result-file.ts"
import { inFolder } from "../workspace.ts"
import type { FindingTarget } from "./finding-thread.ts"

export type Anchors = ReadonlyMap<string, Anchor>

const unknown = (): Effect.Effect<Anchors> => Effect.succeed(new Map())

const workspaceFileAt = (run: ReviewRun, artifact: number | null): string | undefined => {
  if (artifact === null) return undefined

  const path = run.artifacts[artifact]?.path

  return path === undefined ? undefined : workspaceFileOf(run, path)
}

export const workspaceUriOf = (folder: string | undefined, run: ReviewRun, artifact: number | null): string | undefined => {
  if (folder === undefined) return undefined

  const file = workspaceFileAt(run, artifact)

  return file === undefined ? undefined : vscode.Uri.joinPath(vscode.Uri.parse(folder), file).toString()
}

export const anchorsOf = (folder: string | undefined, run: ReviewRun, artifact: number | null): Promise<Anchors> => {
  if (folder === undefined || artifact === null) return Promise.resolve(new Map())

  const file = workspaceFileAt(run, artifact)

  if (file === undefined) return Promise.resolve(new Map())

  return Effect.runPromise(
    inFolder(folder)(readCurrentFile(file)).pipe(
      Effect.map((current): Anchors => {
        const matcher = createAnchor(artifactContents(run, artifact), current)
        const anchors = new Map<string, Anchor>()

        for (const finding of run.findings) {
          if (finding.artifactIndex === artifact) {
            anchors.set(finding.guid, fixAnchorWith(matcher, lineSpan(finding.region), finding.fix))
          }
        }

        return anchors
      }),
      Effect.catchTags({ NoWorkspaceFolder: unknown, FileAccessFailed: unknown })
    )
  )
}

export interface CurrentPlace {
  readonly uri: vscode.Uri
  readonly line: number
}

const noPlace = (): CurrentPlace | undefined => undefined

export const currentPlace = (target: FindingTarget) => {
  const finding = target.run.findings.find((candidate) => candidate.guid === target.guid)
  const file = finding === undefined ? undefined : workspaceFileAt(target.run, finding.artifactIndex)

  if (target.folder === undefined || finding === undefined || file === undefined) {
    return Effect.sync(noPlace)
  }

  const root = vscode.Uri.parse(target.folder)
  const span = lineSpan(finding.region)

  return inFolder(target.folder)(readCurrentFile(file)).pipe(
    Effect.map((current): CurrentPlace | undefined => {
      const anchor = fixAnchor(artifactContents(target.run, finding.artifactIndex), current, span, finding.fix)

      if (anchor.kind === "deleted") return undefined

      return {
        uri: vscode.Uri.joinPath(root, file),
        line: (anchor.kind === "current" ? anchor.startLine : span.startLine) - 1
      }
    })
  )
}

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
  const file = finding === undefined ? undefined : workspaceFileAt(target.run, finding.artifactIndex)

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
