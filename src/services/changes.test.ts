import { describe, expect, it } from "@effect/vitest"
import { Deferred, Effect, Fiber, Latch, Queue } from "effect"
import { handleChanges, isChanged, type Changes } from "./changes.ts"

describe("isChanged", () => {
  const changes = new Set(["file:///work/src", "file:///work/main.c"])

  it("変わったファイルと、変わったフォルダの下のファイルを見分ける", () => {
    expect(isChanged("file:///work/main.c", changes)).toBe(true)
    expect(isChanged("file:///work/src", changes)).toBe(true)
    expect(isChanged("file:///work/src/deep/a.c", changes)).toBe(true)
  })

  it("名前の先頭が同じだけのファイルと、変わったファイルの親のフォルダは、変わったとしない", () => {
    expect(isChanged("file:///work/src-old/a.c", changes)).toBe(false)
    expect(isChanged("file:///work/main.cpp", changes)).toBe(false)
    expect(isChanged("file:///work", changes)).toBe(false)
    expect(isChanged("main.c", changes)).toBe(false)
  })
})

describe("handleChanges", () => {
  it.effect("処理は1つずつ動かし、処理中に届いた変化は、終わってから1回にまとめて処理する", () =>
    Effect.gen(function* () {
      const queue = yield* Queue.unbounded<Changes>()
      const handled: Array<ReadonlyArray<string>> = []
      const started = Latch.makeUnsafe()
      const finish = Latch.makeUnsafe()
      const settled = Latch.makeUnsafe()

      const fiber = yield* Effect.forkChild(
        handleChanges(queue, (changes) =>
          Effect.gen(function* () {
            handled.push([...changes])

            if (handled.length > 1) return yield* settled.open

            yield* started.open

            return yield* finish.await
          }).pipe(Effect.asVoid)
        )
      )

      yield* Queue.offer(queue, new Set(["a"]))
      yield* started.await
      yield* Queue.offerAll(queue, [new Set(["b", "c"]), new Set<string>(), new Set(["c", "d"])])
      expect(handled).toStrictEqual([["a"]])

      yield* finish.open
      yield* settled.await
      yield* Fiber.interrupt(fiber)

      expect(handled).toStrictEqual([["a"], ["b", "c", "d"]])
    })
  )

  it.effect("変わったファイルの分からない知らせでも、1回処理する", () =>
    Effect.gen(function* () {
      const queue = yield* Queue.unbounded<Changes>()
      const handled = yield* Deferred.make<Changes>()
      const fiber = yield* Effect.forkChild(handleChanges(queue, (changes) => Effect.asVoid(Deferred.succeed(handled, changes))))

      yield* Queue.offer(queue, new Set<string>())

      expect((yield* Deferred.await(handled)).size).toBe(0)
      yield* Fiber.interrupt(fiber)
    })
  )
})
