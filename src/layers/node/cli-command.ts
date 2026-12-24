import { Effect, Schema, type Result } from "effect"
import { parseOptions, type CliOption, type CliOptions } from "./cli-args.ts"
import { locateOptions } from "./locate-path.ts"

export class InvalidArguments extends Schema.TaggedError<InvalidArguments, { readonly brand: unique symbol }>()("InvalidArguments", {
  detail: Schema.String
}) {}

export interface Workspace {
  readonly cwd: string
  readonly version: string
}

export const orInvalidArguments = <A>(read: Result.Result<A, string>): Effect.Effect<A, InvalidArguments> =>
  Effect.mapError(Effect.fromResult(read), (detail) => new InvalidArguments({ detail }))

export const defineCommand = <A, E, R>(
  options: ReadonlyArray<CliOption>,
  run: (options: CliOptions, workspace: Workspace) => Effect.Effect<A, E, R>
) => ({
  options,
  run: (args: ReadonlyArray<string>, workspace: Workspace): Effect.Effect<A, E | InvalidArguments, R> =>
    orInvalidArguments(parseOptions(args, options)).pipe(
      Effect.flatMap((parsed) => Effect.promise(() => locateOptions(parsed, workspace.cwd))),
      Effect.flatMap((located) => run(located, workspace))
    )
})
