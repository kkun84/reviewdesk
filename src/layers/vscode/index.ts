import * as vscode from "vscode"
import { Cause, Effect, type ManagedRuntime } from "effect"
import type { CommandError } from "./command-errors.ts"
import { LoggerLive, type LogView } from "./logger.ts"

export const vscodeLayer = LoggerLive

export type AppRuntime = ManagedRuntime.ManagedRuntime<LogView, never>

export type Report = (effect: Effect.Effect<unknown, CommandError, LogView>) => Effect.Effect<void, never, LogView>

export type RunEffect = <A>(effect: Effect.Effect<A, never, LogView>) => Promise<A>

export interface Runner {
  readonly run: RunEffect
  readonly start: (effect: Effect.Effect<void, never, LogView>) => vscode.Disposable
}

const logDefects = <A, R>(effect: Effect.Effect<A, never, R>): Effect.Effect<A, never, R> =>
  Effect.tapCause(effect, (cause) =>
    Cause.hasInterruptsOnly(cause) ? Effect.void : Effect.logError("failed unexpectedly", Cause.pretty(cause))
  )

export const runnerOf = (runtime: AppRuntime): Runner => ({
  run: (effect) => runtime.runPromise(logDefects(effect)),
  start: (effect) => {
    const fiber = runtime.runFork(logDefects(effect))

    return new vscode.Disposable(() => {
      fiber.interruptUnsafe()
    })
  }
})
