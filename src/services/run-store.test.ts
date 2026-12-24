import { describe, expect, it } from "@effect/vitest"
import { Effect, Fiber, Latch } from "effect"
import type { ReviewRun } from "../core/review-run.ts"
import { sampleRun } from "../layers/test/runs.ts"
import type { RunContent } from "./history.ts"
import { FileAccessFailed } from "./errors.ts"
import { runStore, type FileStamp, type FolderListing } from "./run-store.ts"

const A = "file:///work/.review-history/20261210-090000-0001.reviewdesk.sarif"

const B = "file:///work/.review-history/20261210-090000-0002.reviewdesk.sarif"

const FILE_A = ".review-history/20261210-090000-0001.reviewdesk.sarif"

const FILE_B = ".review-history/20261210-090000-0002.reviewdesk.sarif"

const runNamed = (name: string): ReviewRun => ({ ...sampleRun, tool: { name, version: "1" } })

const nameOf = (content: RunContent | undefined): string | undefined =>
  content?.status === "complete" ? content.run.tool.name : content?.reason

interface Saved {
  readonly stamp: FileStamp
  readonly name: string
}

interface Pause {
  readonly reached: Latch.Latch
  readonly resume: Latch.Latch
}

const disk = () => {
  const saved = new Map<string, Saved>()
  const reads: Array<string> = []
  const pauses: Array<Pause> = []
  const locked = new Set<string>()
  let clock = 0

  const save = (source: string, name: string): void => {
    clock += 1
    saved.set(source, { name, stamp: { mtime: clock, size: name.length } })
  }

  const store = runStore({
    stamp: (source) => Effect.sync(() => saved.get(source)?.stamp ?? null),
    read: (source) =>
      Effect.gen(function* () {
        reads.push(source)

        if (locked.has(source)) return yield* new FileAccessFailed({ path: source, detail: "locked" })

        const found = saved.get(source)
        const pause = pauses.shift()

        if (pause !== undefined) {
          yield* pause.reached.open
          yield* pause.resume.await
        }

        return found === undefined ? { status: "invalid", reason: "not found" } : { status: "complete", run: runNamed(found.name) }
      })
  })

  const pauseNextRead = Effect.sync(() => {
    const pause = { reached: Latch.makeUnsafe(), resume: Latch.makeUnsafe() }
    pauses.push(pause)

    return pause
  })

  let notified = 0

  const subscription = store.onDidChange(() => {
    notified += 1
  })

  return { store, saved, save, locked, reads, pauseNextRead, notified: () => notified, subscription }
}

const folder = (key: string, ...files: ReadonlyArray<readonly [file: string, source: string]>): FolderListing<never> => ({
  folder: { key, name: key },
  list: Effect.succeed(files.map(([file, source]) => ({ file, source })))
})

const unchanged = () => false

const changed = () => true

describe("RunStore.load", () => {
  it.effect("更新時刻と大きさが同じ間は読み直さず、同じ値を返し、知らせない", () =>
    Effect.gen(function* () {
      const { store, save, reads, notified } = disk()
      save(A, "first")

      const first = yield* store.load(A)
      expect(notified()).toBe(1)
      expect(yield* store.load(A)).toBe(first)
      expect(reads).toStrictEqual([A])
      expect(notified()).toBe(1)
      expect(store.content(A)).toBe(first)
    })
  )

  it.effect("更新時刻か大きさが変わるか、変わったと知らされると読み直す", () =>
    Effect.gen(function* () {
      const { store, saved, reads } = disk()
      saved.set(A, { name: "first", stamp: { mtime: 1, size: 1 } })
      yield* store.load(A)

      saved.set(A, { name: "later", stamp: { mtime: 2, size: 1 } })
      expect(nameOf(yield* store.load(A))).toBe("later")

      saved.set(A, { name: "larger", stamp: { mtime: 2, size: 2 } })
      expect(nameOf(yield* store.load(A))).toBe("larger")

      saved.set(A, { name: "notified", stamp: { mtime: 2, size: 2 } })
      expect(nameOf(yield* store.load(A))).toBe("larger")
      expect(nameOf(yield* store.load(A, true))).toBe("notified")
      expect(reads).toHaveLength(4)
    })
  )

  it.effect("ファイルが無ければ読めない理由を持ち、置かれたら読む", () =>
    Effect.gen(function* () {
      const { store, save } = disk()

      expect(yield* store.load(A)).toStrictEqual({ status: "invalid", reason: "not found" })
      expect(store.run(A)).toBeUndefined()

      save(A, "placed")
      yield* store.load(A)
      expect(store.run(A)?.tool.name).toBe("placed")
    })
  )

  it.effect("読めなかったファイルは、更新時刻と大きさが同じでも、次に読み直す", () =>
    Effect.gen(function* () {
      const { store, save, locked } = disk()
      const folders = [folder("work", [FILE_A, A], [FILE_B, B])]
      save(A, "a")
      save(B, "b")
      locked.add(A).add(B)
      yield* store.refresh(folders, unchanged)
      expect(store.content(A)).toStrictEqual({ status: "invalid", reason: "locked" })

      locked.clear()
      expect(nameOf(yield* store.load(A))).toBe("a")
      yield* store.refresh(folders, unchanged)
      expect(store.run(B)?.tool.name).toBe("b")
    })
  )

  it.effect("読んでいたファイルが消えたら、前の中身を返さない", () =>
    Effect.gen(function* () {
      const { store, saved, save } = disk()
      save(A, "first")
      yield* store.load(A)
      saved.delete(A)

      expect(nameOf(yield* store.load(A))).toBe("not found")
    })
  )
})

describe("RunStore.loadの順序", () => {
  it.effect("遅い読み込みの間に別の読み込みが始まっても、後から始めた読み込みの中身が残る", () =>
    Effect.gen(function* () {
      const { store, save, pauseNextRead } = disk()
      save(A, "old")
      const pause = yield* pauseNextRead
      const slow = yield* Effect.forkChild(store.load(A))
      yield* pause.reached.await

      save(A, "new")
      const next = yield* Effect.forkChild(store.load(A, true))
      yield* pause.resume.open
      yield* Fiber.join(slow)
      yield* Fiber.join(next)

      expect(nameOf(store.content(A))).toBe("new")
    })
  )

  it.effect("読み込みを途中でやめても、次の読み込みは進む", () =>
    Effect.gen(function* () {
      const { store, save, pauseNextRead } = disk()
      save(A, "a")
      const pause = yield* pauseNextRead
      const stopped = yield* Effect.forkChild(store.load(A))
      yield* pause.reached.await
      yield* Fiber.interrupt(stopped)

      expect(nameOf(yield* store.load(A))).toBe("a")
    })
  )

  it.effect("1つのファイルの読み込みが遅くても、別のファイルは待たずに読める", () =>
    Effect.gen(function* () {
      const { store, save, pauseNextRead } = disk()
      save(A, "a")
      save(B, "b")
      const pause = yield* pauseNextRead
      const slow = yield* Effect.forkChild(store.load(A))
      yield* pause.reached.await

      expect(nameOf(yield* store.load(B))).toBe("b")

      yield* pause.resume.open
      yield* Fiber.join(slow)
    })
  )
})

describe("RunStore.write", () => {
  it.effect("書いた実行をすぐに出して知らせ、次は必ずファイルから読む", () =>
    Effect.gen(function* () {
      const { store, saved, save, notified } = disk()
      save(A, "first")
      yield* store.load(A)
      const written = { run: runNamed("replied"), added: 1 }

      expect(yield* store.write(A, Effect.succeed(written))).toBe(written)
      expect(store.run(A)).toBe(written.run)
      expect(notified()).toBe(2)

      saved.set(A, { name: "on disk", stamp: { mtime: 1, size: "first".length } })
      expect(nameOf(yield* store.load(A))).toBe("on disk")
    })
  )

  it.effect("書く前に始まった読み込みは、書いた実行を古い中身で上書きしない", () =>
    Effect.gen(function* () {
      const { store, save, pauseNextRead } = disk()
      save(A, "old")
      const pause = yield* pauseNextRead
      const slow = yield* Effect.forkChild(store.load(A))
      yield* pause.reached.await

      const writing = yield* Effect.forkChild(store.write(A, Effect.succeed({ run: runNamed("replied") })))
      yield* pause.resume.open
      yield* Fiber.join(slow)
      yield* Fiber.join(writing)

      expect(store.run(A)?.tool.name).toBe("replied")
    })
  )

  it.effect("書けなければ、前の実行を残し、知らせずに失敗を返す", () =>
    Effect.gen(function* () {
      const { store, save, notified } = disk()
      save(A, "first")
      yield* store.load(A)

      expect(yield* Effect.flip(store.write(A, Effect.fail("rejected" as const)))).toBe("rejected")
      expect(store.run(A)?.tool.name).toBe("first")
      expect(notified()).toBe(1)

      save(A, "later")
      expect(nameOf(yield* store.load(A))).toBe("later")
    })
  )
})

describe("RunStore.refresh", () => {
  it.effect("フォルダごとに実行を並べ、変わったと知らされたファイルだけを読み直し、1回だけ知らせる", () =>
    Effect.gen(function* () {
      const { store, save, reads, notified } = disk()
      save(A, "a")
      save(B, "b")
      const folders = [folder("work", [FILE_A, A], [FILE_B, B])]
      yield* store.refresh(folders, unchanged)

      expect(
        store.history().map(({ folder: { key }, runs }) => [key, runs.map(({ id, file, source }) => [id, file, source])])
      ).toStrictEqual([
        [
          "work",
          [
            ["20261210-090000-0002", FILE_B, B],
            ["20261210-090000-0001", FILE_A, A]
          ]
        ]
      ])
      expect(notified()).toBe(1)

      save(B, "b replied")
      yield* store.refresh(folders, (source) => source === B)
      expect(reads.toSorted()).toStrictEqual([A, B, B])
      expect(store.history()[0]?.runs.map((entry) => nameOf(entry))).toStrictEqual(["b replied", "a"])
      expect(notified()).toBe(2)
    })
  )

  it.effect("同じ結果ファイルが2つのフォルダに並ぶ時は、読み込みを共有し、フォルダからの相対パスで並べる", () =>
    Effect.gen(function* () {
      const { store, save, reads } = disk()
      save(A, "a")
      yield* store.refresh([folder("parent", [`child/${FILE_A}`, A]), folder("child", [FILE_A, A])], unchanged)

      expect(store.history().map(({ runs }) => runs.map(({ file }) => file))).toStrictEqual([[`child/${FILE_A}`], [FILE_A]])
      expect(reads).toStrictEqual([A])
    })
  )

  it.effect("一覧から消えた実行は忘れ、履歴の外から開いた実行は残す", () =>
    Effect.gen(function* () {
      const { store, saved, save } = disk()
      save(A, "a")
      save(B, "outside")
      yield* store.load(B)
      yield* store.refresh([folder("work", [FILE_A, A])], unchanged)
      saved.delete(A)
      yield* store.refresh([folder("work")], unchanged)

      expect(store.history()).toStrictEqual([{ folder: { key: "work", name: "work" }, runs: [] }])
      expect(store.content(A)).toBeUndefined()
      expect(store.run(B)?.tool.name).toBe("outside")
    })
  )

  it.effect("返信を書いた実行は、一覧にもすぐに出る", () =>
    Effect.gen(function* () {
      const { store, save } = disk()
      save(A, "a")
      yield* store.refresh([folder("work", [FILE_A, A])], changed)
      yield* store.write(A, Effect.succeed({ run: runNamed("replied") }))

      expect(store.history()[0]?.runs.map((entry) => nameOf(entry))).toStrictEqual(["replied"])
    })
  )
})

describe("RunStore.refreshで読むフォルダ", () => {
  it.effect("1つのフォルダを一覧にできなくても、他のフォルダの実行を出し、できなかったフォルダは前の一覧を残し、失敗を返す", () =>
    Effect.gen(function* () {
      const { store, save, reads } = disk()
      const broken = { folder: { key: "broken", name: "broken" }, list: Effect.fail("unreadable" as const) }
      save(A, "a")
      save(B, "b")

      expect(yield* Effect.flip(store.refresh([broken, folder("work", [FILE_B, B])], unchanged))).toBe("unreadable")
      expect(store.history().map(({ runs }) => runs.map((entry) => nameOf(entry)))).toStrictEqual([[], ["b"]])

      yield* store.refresh([folder("broken", [FILE_A, A]), folder("work", [FILE_B, B])], unchanged)
      save(B, "b replied")

      expect(yield* Effect.flip(store.refresh([broken, folder("work", [FILE_B, B])], changed))).toBe("unreadable")
      expect(store.history().map(({ runs }) => runs.map((entry) => nameOf(entry)))).toStrictEqual([["a"], ["b replied"]])
      expect(reads).toStrictEqual([B, A, B])
    })
  )

  it.effect("フォルダの一覧も結果ファイルも同時に読み、1つが遅くても他を待たせない", () =>
    Effect.gen(function* () {
      const { store, save, pauseNextRead } = disk()
      const slow = folder("slow", [FILE_A, A])
      const fast = folder("fast", [FILE_B, B])
      const fastListed = Latch.makeUnsafe()
      save(A, "a")
      save(B, "b")
      const pauses = [yield* pauseNextRead, yield* pauseNextRead]

      const refreshing = yield* Effect.forkChild(
        store.refresh(
          [
            { ...slow, list: Effect.andThen(fastListed.await, slow.list) },
            { ...fast, list: Effect.tap(fast.list, () => fastListed.open) }
          ],
          unchanged
        )
      )

      yield* Effect.forEach(pauses, ({ reached }) => reached.await)
      yield* Effect.forEach(pauses, ({ resume }) => resume.open)
      yield* Fiber.join(refreshing)

      expect(store.history().map(({ runs }) => runs.map((entry) => nameOf(entry)))).toStrictEqual([["a"], ["b"]])
    })
  )
})

describe("RunStore.onDidChange", () => {
  it.effect("やめた後は知らせない", () =>
    Effect.gen(function* () {
      const { store, save, notified, subscription } = disk()
      save(A, "a")
      subscription.dispose()
      yield* store.load(A)

      expect(notified()).toBe(0)
    })
  )
})
