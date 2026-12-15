import * as vscode from "vscode"
import { Effect } from "effect"
import { parseSarif } from "../../../core/parse-run.ts"
import { resultId, type FindingState } from "../../../core/review-run.ts"
import type { RunEntry } from "../../../services/history.ts"
import { readResultText, replyToFinding } from "../../../services/result-file.ts"
import { personAuthor } from "../author.ts"
import { atUri } from "../workspace.ts"
import type { RunCache } from "./run-cache.ts"

const displayFile = (uri: vscode.Uri): string => {
  const folder = vscode.workspace.getWorkspaceFolder(uri)

  if (folder !== undefined) return vscode.workspace.asRelativePath(uri, false)

  return uri.scheme === "file" ? uri.fsPath : uri.toString()
}

export const loadResultUri = (uri: vscode.Uri): Effect.Effect<RunEntry> => {
  const id = resultId(uri.path)
  const file = displayFile(uri)
  const target = atUri(uri)

  return target.provide(readResultText(target.file)).pipe(
    Effect.map((text): RunEntry => {
      const parsed = parseSarif(text)

      return parsed.ok ? { status: "complete", id, file, run: parsed.run } : { status: "invalid", id, file, reason: parsed.reason }
    }),
    Effect.catchTags({
      FileAccessFailed: (error) => Effect.succeed<RunEntry>({ status: "invalid", id, file, reason: error.detail }),
      NoWorkspaceFolder: () =>
        Effect.succeed<RunEntry>({ status: "invalid", id, file, reason: vscode.l10n.t("Open a folder to see the review history.") })
    })
  )
}

export const replyAtSource = (cache: RunCache, source: string, guid: string, text: string, state?: FindingState) =>
  Effect.gen(function* () {
    const uri = vscode.Uri.parse(source)
    const location = atUri(uri)
    yield* location.provide(
      replyToFinding({
        resultFile: location.file,
        guid,
        author: personAuthor(),
        text,
        ...(state === undefined ? {} : { state })
      })
    )

    const entry = yield* loadResultUri(uri)
    yield* Effect.sync(() => {
      cache.put(source, entry)
    })
  })
