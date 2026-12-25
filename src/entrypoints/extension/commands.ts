import * as vscode from "vscode"
import { Cause, Effect, Option, Schema } from "effect"
import type { AppRuntime } from "../../layers/vscode/index.ts"
import { LogView } from "../../layers/vscode/logger.ts"
import { errorMessage, hasLoggedDetail } from "../../layers/vscode/notifier.ts"
import { InvalidCommandArguments, UnexpectedFailure, type CommandError } from "../../layers/vscode/command-errors.ts"
import type { COMMAND_USE_CASES, CommandId } from "./command-use-cases.ts"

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

  yield* Effect.promise(() => vscode.window.showErrorMessage(errorMessage(failure), ...(hasLoggedDetail(failure) ? [showLog] : []))).pipe(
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
          ? Effect.logWarning(`${id} failed`).pipe(
              Effect.annotateLogs(Object.fromEntries(Object.entries(failure.value))),
              Effect.as(failure.value)
            )
          : Effect.logError(`${id} failed unexpectedly`, Cause.pretty(cause)).pipe(Effect.as(new UnexpectedFailure()))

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
