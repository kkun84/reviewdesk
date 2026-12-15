import * as vscode from "vscode"
import { Cause, Effect, Option, Schema } from "effect"
import type { ManagedRuntime } from "effect"
import { baseName } from "../../core/paths.ts"
import { LogView } from "../../layers/vscode/logger.ts"
import { errorMessage, hasLoggedDetail } from "../../layers/vscode/notifier.ts"
import { confirmAndDeleteRun } from "../../layers/vscode/viewer/delete-run.ts"
import { openOverview, openTarget, openWorkspaceFile, overviewOf, runSourceOf, workspaceFileOf } from "../../layers/vscode/viewer/open.ts"
import { revealRun, runFileUri } from "../../layers/vscode/viewer/run-file.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import {
  FileAccessFailed,
  InvalidCommandArguments,
  NotARun,
  NotInWorkspace,
  UnexpectedFailure,
  type CommandError
} from "../../services/errors.ts"

export type AppRuntime = ManagedRuntime.ManagedRuntime<LogView, never>

export interface Command {
  readonly id: string
  readonly register: (runtime: AppRuntime) => vscode.Disposable
}

const notifyFailure = Effect.fn("notifyFailure")(function* (failure: CommandError) {
  const log = yield* LogView
  const showLog = vscode.l10n.t("Show Log")

  yield* Effect.promise(() =>
    Promise.resolve(vscode.window.showErrorMessage(errorMessage(failure), ...(hasLoggedDetail(failure) ? [showLog] : [])))
  ).pipe(
    Effect.flatMap((picked) => (picked === showLog ? log.show : Effect.void)),
    Effect.forkDetach
  )
})

export const reportFailures =
  (id: string) =>
  <A, R>(effect: Effect.Effect<A, CommandError, R>): Effect.Effect<void, never, R | LogView> =>
    effect.pipe(
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) {
          return Effect.void
        }

        const failure = Cause.findErrorOption(cause)

        const logged = Option.isSome(failure)
          ? Effect.logWarning(`${id} failed`, failure.value).pipe(Effect.as(failure.value))
          : Effect.logError(`${id} failed unexpectedly`, Cause.pretty(cause)).pipe(Effect.as(new UnexpectedFailure({ command: id })))

        return Effect.flatMap(logged, notifyFailure)
      }),
      Effect.asVoid
    )

export const defineCommand = <A>(id: string, args: Schema.Codec<A>, run: (args: A) => Effect.Effect<unknown, CommandError>): Command => ({
  id,
  register: (runtime) =>
    vscode.commands.registerCommand(id, (...raw: ReadonlyArray<unknown>) =>
      runtime.runPromise(
        Schema.decodeUnknownEffect(args)(raw[0]).pipe(
          Effect.mapError((issue) => new InvalidCommandArguments({ command: id, detail: String(issue) })),
          Effect.flatMap(run),
          reportFailures(id)
        )
      )
    )
})

const OpenArgs = Schema.Struct({
  source: Schema.String,
  artifact: Schema.optional(Schema.Finite),
  pair: Schema.optional(Schema.Finite),
  line: Schema.optional(Schema.Finite)
})

const UriArg = Schema.declare((input): input is vscode.Uri => input instanceof vscode.Uri)

const RunArgs = Schema.Struct({ folder: Schema.String, file: Schema.String })

export const RunNodeArgs = Schema.Struct({
  kind: Schema.Literal("run"),
  folder: Schema.Struct({ key: Schema.String }),
  entry: Schema.Struct({ file: Schema.String, id: Schema.String })
})

export const commands = (cache: RunCache, extensionId: string): ReadonlyArray<Command> => [
  defineCommand("swarmReview.openSettings", Schema.Unknown, () =>
    Effect.promise(() => Promise.resolve(vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${extensionId}`)))
  ),
  defineCommand("swarmReview.open", OpenArgs, (target) =>
    Effect.fromNullishOr(cache.run(target.source)).pipe(
      Effect.mapError(() => new NotARun({ file: target.source })),
      Effect.flatMap((run) =>
        Effect.tryPromise({
          try: () => openTarget(run, target),
          catch: (error) => new FileAccessFailed({ path: target.source, detail: String(error) })
        })
      ),
      Effect.filterOrFail(
        (opened) => opened,
        () => new InvalidCommandArguments({ command: "swarmReview.open", detail: "no such file in the review" })
      )
    )
  ),
  defineCommand("swarmReview.openRun", RunArgs, ({ folder, file }) =>
    Effect.flatMap(runFileUri(folder, file), (uri) =>
      Effect.tryPromise({
        try: () => openOverview(uri),
        catch: (error) => new FileAccessFailed({ path: file, detail: String(error) })
      })
    )
  ),
  defineCommand("swarmReview.openFileOverview", UriArg, (uri) =>
    Effect.fromNullishOr(overviewOf(uri)).pipe(
      Effect.mapError(
        () => new InvalidCommandArguments({ command: "swarmReview.openFileOverview", detail: "not a file of a review result" })
      ),
      Effect.flatMap((result) =>
        Effect.tryPromise({
          try: () => openOverview(result),
          catch: (error) => new FileAccessFailed({ path: result.toString(), detail: String(error) })
        })
      )
    )
  ),
  defineCommand("swarmReview.openWorkspaceFile", UriArg, (uri) =>
    Effect.gen(function* () {
      const run = yield* Effect.fromNullishOr(cache.run(runSourceOf(uri) ?? "")).pipe(
        Effect.mapError(() => new NotARun({ file: uri.toString() }))
      )

      const file = yield* Effect.fromNullishOr(workspaceFileOf(run, uri)).pipe(
        Effect.mapError(() => new NotInWorkspace({ file: baseName(uri.path) }))
      )

      const editor = vscode.window.activeTextEditor
      const line = editor?.document.uri.toString() === uri.toString() ? editor.selection.active.line : undefined

      return yield* Effect.tryPromise({
        try: () => openWorkspaceFile(file, line),
        catch: (error) => new FileAccessFailed({ path: file.uri.toString(), detail: String(error) })
      })
    })
  ),
  defineCommand("swarmReview.deleteRun", RunNodeArgs, ({ folder, entry }) => confirmAndDeleteRun(folder.key, entry)),
  defineCommand("swarmReview.revealRun", RunNodeArgs, ({ folder, entry }) => revealRun(folder.key, entry.file))
]
