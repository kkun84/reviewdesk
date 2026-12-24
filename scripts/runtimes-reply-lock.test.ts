import { once } from "node:events"
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { setTimeout as delay } from "node:timers/promises"
import { Effect } from "effect"
import { afterAll, describe, expect, it } from "vitest"
import { withResultLock } from "../src/layers/node/result-lock.ts"
import { LARGE_RESULT, repliesIn, RESULT } from "./runtimes-contract/large-result.ts"
import { implementations, otherNames, outcomeOf, startNode, writeReplyScripts, type Start } from "./runtimes-contract/replies.ts"

const TIMEOUT = { timeout: 120_000 }
const REPLIES = 10
const POWERSHELL_REPLIES = 3
const MIXED_REPLIES = 2
const LOCK = `${RESULT}.reviewdesk-lock`
const LOCK_WAIT = /(LOCK_WAIT_MS = |\$LockWaitMs = )[\de_]+/u

const TIMED_OUT = `${RESULT}を読み書きできません: 他のプロセスの返信が終わるのを待ちましたが、順番が来ませんでした。少し待ってから、もう一度実行してください`

const folder = await mkdtemp(join(tmpdir(), "reviewdesk-lock-"))
const scripts = join(folder, "scripts")
const impatient = join(folder, "impatient")

await writeReplyScripts(scripts, (contents) => contents)

await writeReplyScripts(impatient, (contents) => contents.replace(LOCK_WAIT, "$1300"))

const runtimes = await implementations()
const starts = runtimes.map(([, start]) => start)

const repliesOf = (name: string): number => (["powershell", "pwsh"].includes(name) ? POWERSHELL_REPLIES : REPLIES)

const groups: ReadonlyArray<readonly [name: string, starts: ReadonlyArray<Start>]> = [
  ...runtimes.map(([name, start]) => [name, Array.from({ length: repliesOf(name) }, () => start)] as const),
  ["全ての実装を混ぜた組", Array.from({ length: MIXED_REPLIES }, () => starts).flat()]
]

const newWorkspace = async (): Promise<string> => {
  const cwd = await mkdtemp(join(folder, "ws-"))
  await writeFile(join(cwd, RESULT), LARGE_RESULT)

  return cwd
}

const savedReplies = async (cwd: string): Promise<ReadonlyArray<string>> => repliesIn(await readFile(join(cwd, RESULT), "utf8"))

const untilLocked = async (cwd: string): Promise<void> => {
  const names = await readdir(cwd)

  if (names.includes(LOCK)) return

  await delay(1)
  await untilLocked(cwd)
}

const NO_FLOCK = `${RESULT}を読み書きできません: Error: flockコマンドがありません。返信を失わずに書くために要るので、util-linuxかBusyBoxのflockを入れてください`

afterAll(() => rm(folder, { recursive: true, force: true }))

describe("別々のプロセスからの返信", () => {
  it.each(groups)("%sで同時に返信しても、成功と返した返信が全て残り、排他のファイルは残らない", TIMEOUT, async (_name, group) => {
    const cwd = await newWorkspace()
    const outcomes = await Promise.all(group.map((start, at) => outcomeOf(start(scripts, { message: `返信${at}`, cwd }))))

    expect(outcomes.map(({ exitCode }) => exitCode)).toStrictEqual(group.map(() => 0))
    expect(await savedReplies(cwd)).toStrictEqual(group.map((_, at) => `返信${at}`).toSorted())
    expect(await readdir(cwd)).toStrictEqual([RESULT])
  })

  it.each(runtimes)(
    "%sで、同じ結果ファイルを別の名前でも指して同時に返信しても、全て残り、結果ファイルの名前は変わらない",
    TIMEOUT,
    async (name, start) => {
      const cwd = await newWorkspace()
      const names = [RESULT, ...(await otherNames(cwd))]
      const before = await readdir(cwd, { withFileTypes: true })
      const messages = Array.from({ length: repliesOf(name) }, (_, at) => `返信${at}`)

      const outcomes = await Promise.all(
        messages.map((message, at) => outcomeOf(start(scripts, { message, cwd, result: names[at % names.length] })))
      )

      expect(outcomes.map(({ exitCode }) => exitCode)).toStrictEqual(messages.map(() => 0))
      expect(await savedReplies(cwd)).toStrictEqual(messages.toSorted())
      expect(await readdir(cwd, { withFileTypes: true })).toStrictEqual(before)
    }
  )

  it.each(runtimes)("%sの返信を、排他を取っている間に強制終了しても、次の返信をどの実装でも書ける", TIMEOUT, async (_name, start) => {
    const cwd = await newWorkspace()
    const killed = start(scripts, { message: "強制終了", cwd })
    const closed = once(killed, "close")
    await untilLocked(cwd)
    killed.kill("SIGKILL")
    await closed
    const outcomes = await Promise.all(starts.map((next, at) => outcomeOf(next(scripts, { message: `次${at}`, cwd }))))

    expect(killed.signalCode).toBe("SIGKILL")
    expect(outcomes.map(({ exitCode }) => exitCode)).toStrictEqual(starts.map(() => 0))
    expect(await savedReplies(cwd)).toEqual(expect.arrayContaining(starts.map((_, at) => `次${at}`)))
    expect(await readdir(cwd)).not.toContain(LOCK)
  })

  it.each(runtimes)("%sは、順番が来なければ、何も書かずに理由を返す", TIMEOUT, async (_name, start) => {
    const cwd = await newWorkspace()

    const outcome = await Effect.runPromise(
      withResultLock(cwd, RESULT, () => Effect.promise(() => outcomeOf(start(impatient, { message: "待った返信", cwd }))))
    )

    expect(outcome.exitCode).toBe(1)
    expect(JSON.parse(outcome.stdout)).toStrictEqual({ ok: false, error: TIMED_OUT })
    expect(await readFile(join(cwd, RESULT), "utf8")).toBe(LARGE_RESULT)
    expect(await readdir(cwd)).toStrictEqual([RESULT])
  })
  it.runIf(process.platform === "linux")("LinuxのNode.jsは、flockコマンドが無ければ、何も書かずに理由を返す", async () => {
    const cwd = await newWorkspace()
    const outcome = await outcomeOf(startNode(scripts, { message: "書けない返信", cwd, env: { PATH: cwd } }))

    expect(outcome.exitCode).toBe(1)
    expect(JSON.parse(outcome.stdout)).toStrictEqual({ ok: false, error: NO_FLOCK })
    expect(await readFile(join(cwd, RESULT), "utf8")).toBe(LARGE_RESULT)
    expect(await readdir(cwd)).toStrictEqual([RESULT])
  })
})
