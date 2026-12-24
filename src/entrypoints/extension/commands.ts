import * as vscode from "vscode"
import { Cause, Effect, Option, Predicate, Schema } from "effect"
import type { ManagedRuntime } from "effect"
import { LogView } from "../../layers/vscode/logger.ts"
import { errorMessage, hasLoggedDetail } from "../../layers/vscode/notifier.ts"
import { openExtensionSettings, openInWorkspace, openOverviewOf, openSnapshot } from "../../layers/vscode/viewer/open-actions.ts"
import { InvalidCommandArguments, UnexpectedFailure, type CommandError } from "../../services/errors.ts"
import type { RunStore } from "../../services/run-store.ts"
import type { COMMAND_USE_CASES, CommandId } from "./command-use-cases.ts"

export type AppRuntime = ManagedRuntime.ManagedRuntime<LogView, never>

interface Command<Id extends CommandId = CommandId> {
  readonly id: Id
  readonly useCase: (typeof COMMAND_USE_CASES)[Id]
  readonly register: (runtime: AppRuntime) => vscode.Disposable
}

type Unregistered<C extends ReadonlyArray<Command>> = Exclude<CommandId, C[number]["id"]>

export const registerAll = <const C extends ReadonlyArray<Command>>(
  runtime: AppRuntime,
  all: C & ([Unregistered<C>] extends [never] ? unknown : { readonly unregistered: Unregistered<C> })
): ReadonlyArray<vscode.Disposable> => all.map((command) => command.register(runtime))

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

export const defineCommand = <Id extends CommandId, A>(
  id: Id,
  useCase: (typeof COMMAND_USE_CASES)[Id],
  args: Schema.Codec<A>,
  run: (args: A) => Effect.Effect<unknown, CommandError>
): Command<Id> => ({
  id,
  useCase,
  register: (runtime) =>
    vscode.commands.registerCommand(id, (...raw: ReadonlyArray<unknown>) =>
      runtime.runPromise(
        Schema.decodeUnknownEffect(args)(raw[0]).pipe(
          Effect.mapError((issue) => new InvalidCommandArguments({ detail: String(issue) })),
          Effect.flatMap(run),
          reportFailures(id),
          Effect.annotateLogs({ useCase })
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

export const ThreadArg = Schema.declare(
  (input): input is vscode.CommentThread => Predicate.hasProperty(input, "comments") && Predicate.hasProperty(input, "uri")
)

export const RunNodeArgs = Schema.Struct({
  value: Schema.Struct({
    kind: Schema.Literal("run"),
    source: Schema.String,
    folder: Schema.Struct({ key: Schema.String }),
    file: Schema.String,
    id: Schema.String
  })
})

export const commands = (store: RunStore, extensionId: string) => [
  defineCommand("reviewdesk.openSettings", "settings.open", Schema.Unknown, () => openExtensionSettings(extensionId)),
  defineCommand("reviewdesk.open", "snapshot.open", OpenArgs, (target) => openSnapshot(store, target)),
  defineCommand("reviewdesk.openFileOverview", "run.open", UriArg, openOverviewOf),
  defineCommand("reviewdesk.openWorkspaceFile", "workspace-file.open", UriArg, (uri) => openInWorkspace(store, uri))
]
