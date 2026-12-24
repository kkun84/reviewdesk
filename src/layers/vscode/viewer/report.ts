import type { Effect } from "effect"
import type { CommandError } from "../../../services/errors.ts"

export type Report = (effect: Effect.Effect<void, CommandError>) => Effect.Effect<void>
