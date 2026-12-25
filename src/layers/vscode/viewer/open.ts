import * as vscode from "vscode"
import { Effect } from "effect"
import { criterionLocation } from "../../../core/document-ref.ts"
import { criterionOf, type ReviewRun } from "../../../core/review-run.ts"
import { FileAccessFailed, NotARun } from "../../../services/errors.ts"
import type { RunStore } from "../../../services/run-store.ts"
import { InvalidCommandArguments } from "../command-errors.ts"
import { fileUri, parseDocumentUri } from "./document-uri.ts"

export const OVERVIEW_VIEW_TYPE = "reviewdesk.overview"

export const OPEN_COMMAND = "reviewdesk.open"

export const OPEN_CRITERION_COMMAND = "reviewdesk.openOverviewCriterion"

export interface SnapshotTarget {
  readonly source: string
  readonly artifact?: number | undefined
  readonly pair?: number | undefined
  readonly line?: number | undefined
}

export interface CriterionTarget {
  readonly source: string
  readonly criterion: string
}

export const attemptOpen = <A>(path: string, open: () => PromiseLike<A>): Effect.Effect<A, FileAccessFailed> =>
  Effect.tryPromise({ try: open, catch: (error) => new FileAccessFailed({ path, detail: String(error) }) })

export const lineStart = (line: number): vscode.Range => new vscode.Range(line, 0, line, 0)

export type Opening = () => Thenable<unknown>

export const criterionOpening = (run: ReviewRun, source: string, criterion: string, viewColumn: vscode.ViewColumn): Opening | undefined =>
  criterionOf(run, criterion) === undefined
    ? undefined
    : () => vscode.window.showTextDocument(fileUri(source, criterionLocation(criterion)), { preview: true, viewColumn })

export const openWith = (
  source: string,
  opening: Opening | undefined
): Effect.Effect<unknown, FileAccessFailed | InvalidCommandArguments> =>
  opening === undefined
    ? Effect.fail(new InvalidCommandArguments({ detail: `no such file in the review ${source}` }))
    : attemptOpen(source, opening)

export const shownRun = (store: RunStore, source: string): Effect.Effect<ReviewRun, NotARun> => {
  const run = store.run(source)

  return run === undefined ? Effect.fail(new NotARun({ file: source })) : Effect.succeed(run)
}

export const openOverviewCriterion = (store: RunStore, { source, criterion }: CriterionTarget) =>
  Effect.flatMap(shownRun(store, source), (run) => openWith(source, criterionOpening(run, source, criterion, vscode.ViewColumn.Active)))

const overviewArguments = (uri: vscode.Uri) => [uri, OVERVIEW_VIEW_TYPE, { preview: true }]

export const overviewCommand = (uri: vscode.Uri): vscode.Command => ({
  command: "vscode.openWith",
  title: vscode.l10n.t("Open Review Overview"),
  arguments: overviewArguments(uri)
})

export const openOverview = Effect.fn("openOverview")(function* (uri: vscode.Uri) {
  const ref = parseDocumentUri(uri) ?? (yield* new InvalidCommandArguments({ detail: `not a file of a review result: ${uri.toString()}` }))

  yield* attemptOpen(ref.source, () =>
    vscode.commands.executeCommand("vscode.openWith", ...overviewArguments(vscode.Uri.parse(ref.source)))
  )
})
