import { spawn } from "node:child_process"
import { once } from "node:events"
import { constants } from "node:fs"
import { open, rm, stat, type FileHandle } from "node:fs/promises"
import { dirname } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Effect, Schema } from "effect"
import { FileAccessFailed } from "../../services/errors.ts"
import { normalizePath } from "../../core/paths.ts"
import { accessInside, insidePath, isMissing, pathExists } from "./real-path.ts"

const LOCK_WAIT_MS = 30_000
const RETRY_MS = 20
const DENIED_ATTEMPTS = 20

const LOCK_SUFFIX = ".reviewdesk-lock"

const TIMED_OUT = "他のプロセスの返信が終わるのを待ちましたが、順番が来ませんでした。少し待ってから、もう一度実行してください"

const NO_FLOCK = "flockコマンドがありません。返信を失わずに書くために要るので、util-linuxかBusyBoxのflockを入れてください"

const READ_WRITE = constants.O_RDWR | constants.O_CREAT

const WINDOWS_EXCLUSIVE = 0x10_00_00_00
const WINDOWS_DELETE_ON_CLOSE = 0x40
const BSD_EXCLUSIVE = 0x20

const IS_WINDOWS = process.platform === "win32"
const IS_BSD = ["darwin", "freebsd", "openbsd"].includes(process.platform)

const isHeld = Schema.is(Schema.Struct({ code: Schema.Literals(["EBUSY", "EAGAIN"]) }))
const isDenied = Schema.is(Schema.Struct({ code: Schema.Literals(["EPERM", "EACCES"]) }))

const flagsFor = (): number => {
  if (IS_WINDOWS) return READ_WRITE | WINDOWS_EXCLUSIVE | WINDOWS_DELETE_ON_CLOSE

  return IS_BSD ? READ_WRITE | BSD_EXCLUSIVE | constants.O_NONBLOCK : READ_WRITE
}

const requireFlock = async (): Promise<void> => {
  try {
    await once(spawn("flock", ["--version"], { stdio: "ignore" }), "close")
  } catch (error) {
    throw isMissing(error) ? new Error(NO_FLOCK, { cause: error }) : error
  }
}

const lockByCommand = async (handle: FileHandle, waitMs: number): Promise<boolean> => {
  const child = spawn("flock", ["3"], { stdio: ["ignore", "ignore", "inherit", handle.fd], timeout: Math.max(1, Math.ceil(waitMs)) })
  await once(child, "close")

  if (child.signalCode !== null) return false

  if (child.exitCode !== 0) throw new Error(`flockコマンドが終了コード${child.exitCode}で失敗しました`)

  return true
}

const isCurrent = async (handle: FileHandle, path: string): Promise<boolean> => {
  const held = await handle.stat({ bigint: true })

  const current = await stat(path, { bigint: true }).catch((cause: unknown) => {
    if (isMissing(cause)) return null

    throw cause
  })

  return current !== null && current.dev === held.dev && current.ino === held.ino
}

const isLocked = async (handle: FileHandle, path: string, waitMs: number): Promise<boolean> =>
  IS_WINDOWS || ((IS_BSD || (await lockByCommand(handle, waitMs))) && (await isCurrent(handle, path)))

const tryLock = async (path: string, waitMs: number): Promise<FileHandle | undefined> => {
  const handle = await open(path, flagsFor())

  try {
    if (await isLocked(handle, path, waitMs)) return handle
  } catch (error) {
    await handle.close()

    throw error
  }

  await handle.close()

  return undefined
}

const acquire = async (path: string, deadline: number, denied = 0): Promise<FileHandle | undefined> => {
  let denials = 0

  try {
    const handle = await tryLock(path, deadline - performance.now())

    if (handle !== undefined) return handle
  } catch (error) {
    const isRemovedWhileOpening = !IS_WINDOWS && isMissing(error) && (await pathExists(dirname(path)))
    denials = isDenied(error) ? denied + 1 : 0

    if (denials >= DENIED_ATTEMPTS || (denials === 0 && !isHeld(error) && !isRemovedWhileOpening)) throw error
  }

  if (performance.now() >= deadline) return undefined

  await delay(RETRY_MS)

  return acquire(path, deadline, denials)
}

const release = async (path: string, handle: FileHandle): Promise<void> => {
  try {
    if (!IS_WINDOWS) await rm(path, { force: true })
  } finally {
    await handle.close()
  }
}

const lockResult = (root: string, file: string) =>
  accessInside(root, file, async (absolute) => {
    if (!IS_WINDOWS && !IS_BSD) await requireFlock()

    const path = `${absolute}${LOCK_SUFFIX}`
    const handle = await acquire(path, performance.now() + LOCK_WAIT_MS)

    return handle === undefined ? undefined : { path, handle }
  }).pipe(
    Effect.filterOrFail(
      (lock) => lock !== undefined,
      () => new FileAccessFailed({ path: file, detail: TIMED_OUT })
    )
  )

export const withResultLock = <A, E, R>(
  root: string,
  file: string,
  use: (realFile: string) => Effect.Effect<A, E, R>
): Effect.Effect<A, E | FileAccessFailed, R> =>
  Effect.gen(function* () {
    const realFile = normalizePath(yield* insidePath(root, file))

    return yield* Effect.acquireUseRelease(
      lockResult(root, realFile),
      () => use(realFile),
      ({ path, handle }) => Effect.promise(() => release(path, handle))
    )
  })
