import { Effect, Queue } from "effect"

export type Changes = ReadonlySet<string>

export const isChanged = (path: string, changes: Changes): boolean => {
  if (changes.has(path)) return true

  const parent = path.lastIndexOf("/")

  return parent > 0 && isChanged(path.slice(0, parent), changes)
}

export const handleChanges = <E, R>(
  changes: Queue.Dequeue<Changes>,
  handle: (changes: Changes) => Effect.Effect<void, E, R>
): Effect.Effect<never, E, R> =>
  Queue.takeAll(changes).pipe(
    Effect.flatMap((batches) => handle(new Set(batches.flatMap((batch) => [...batch])))),
    Effect.forever
  )
