import { assert, describe, expect, it } from "@effect/vitest"
import { DateTime, Effect } from "effect"
import { TestClock } from "effect/testing"
import { HtmlFiles } from "effect/ui/html"
import { TestFiles } from "effect/ui/html/testing"
import { isUuidV4 } from "../../../core/uuid.ts"
import { CHOSEN_NAME, CHOSEN_TEXT, FIRST_FINDING, pickedFile, REPLY_TIME } from "../../test/viewer-files.ts"
import { FileProblem } from "./viewer-files.ts"
import { Clipboard, CopyText, DownloadResult, ReadClipboard, ReadResultFile, StampReply } from "./viewer-commands.ts"
import { CopyTarget, ViewerMessage } from "./viewer-model.ts"

const refusing = {
  readText: () => Promise.reject(new Error("読み取りの許可が無い")),
  writeText: () => Promise.reject(new Error("書き込みの許可が無い"))
}

describe("Viewerのファイルの読み書き", () => {
  it.effect("ファイルをUTF-8として読み、読めないバイト列があれば読めないと返す", () =>
    Effect.gen(function* () {
      const read = yield* ReadResultFile.make({ file: pickedFile, purpose: "open" }).effect

      const broken = yield* ReadResultFile.make({ file: new File([new Uint8Array([0x7b, 0x82, 0xa0])], "a.sarif"), purpose: "import" })
        .effect

      expect([read, broken]).toStrictEqual([
        ViewerMessage.ReadFile({ name: CHOSEN_NAME, text: CHOSEN_TEXT, purpose: "open" }),
        ViewerMessage.FailedReadFile({ problem: FileProblem.NotUtf8({ name: "a.sarif" }), purpose: "import" })
      ])
    })
  )

  it.effect("レビュー結果を、BOMの無いUTF-8のファイルとして、渡した名前でダウンロードする", () =>
    Effect.gen(function* () {
      yield* DownloadResult.make({ text: CHOSEN_TEXT, name: CHOSEN_NAME }).effect
      const [file] = yield* TestFiles.downloads
      assert(file !== undefined)

      expect([file.name, yield* HtmlFiles.readAsBytes(file)]).toStrictEqual([CHOSEN_NAME, new TextEncoder().encode(CHOSEN_TEXT)])
    }).pipe(Effect.provide(TestFiles.layer))
  )
})

describe("Viewerのクリップボードの読み書き", () => {
  const target = CopyTarget.Result()
  const copying = CopyText.make({ text: CHOSEN_TEXT, target, revision: 3 }).effect

  it.effect("渡した文をクリップボードに書き、書けたら何のいつの中身かを添えて返し、書けなければ書けなかったと返す", () =>
    Effect.gen(function* () {
      const written: Array<string> = []

      const copied = yield* Effect.provideService(copying, Clipboard, {
        ...refusing,
        writeText: (text) => Promise.resolve(void written.push(text))
      })

      const failed = yield* Effect.provideService(copying, Clipboard, refusing)

      expect(written).toStrictEqual([CHOSEN_TEXT])
      expect([copied, failed]).toStrictEqual([ViewerMessage.Copied({ target, revision: 3 }), ViewerMessage.FailedCopy({ target })])
    })
  )

  it.effect("ブラウザがボタンを押した操作として扱う間に書けるよう、何も待たずに書き始める", () =>
    Effect.gen(function* () {
      const written: Array<string> = []

      yield* Effect.provideService(copying, Clipboard, {
        ...refusing,
        writeText: (text) => {
          written.push(text)

          return Promise.withResolvers<void>().promise
        }
      }).pipe(Effect.forkChild({ startImmediately: true }))

      expect(written).toStrictEqual([CHOSEN_TEXT])
    })
  )

  it.effect("クリップボードを読めたら中身を返し、読めなければ読めなかったと返す", () =>
    Effect.gen(function* () {
      const reading = ReadClipboard.make().effect
      const read = yield* Effect.provideService(reading, Clipboard, { ...refusing, readText: () => Promise.resolve(CHOSEN_TEXT) })
      const failed = yield* Effect.provideService(reading, Clipboard, refusing)

      expect([read, failed]).toStrictEqual([ViewerMessage.ReadClipboard({ text: CHOSEN_TEXT }), ViewerMessage.FailedReadClipboard()])
    })
  )
})

describe("Viewerの返信のidと時刻", () => {
  it.effect("返信ごとに違うUUID v4のidと、今の時刻を付ける", () =>
    Effect.gen(function* () {
      const stamping = StampReply.make({ guid: FIRST_FINDING, action: "complete" }).effect
      yield* TestClock.setTime(DateTime.toEpochMillis(DateTime.makeUnsafe(REPLY_TIME)))
      const stamps = [yield* stamping, yield* stamping]

      expect(stamps).toStrictEqual(
        stamps.map(({ id }) => ViewerMessage.Stamped({ guid: FIRST_FINDING, action: "complete", id, time: REPLY_TIME }))
      )
      expect(stamps.map(({ id }) => isUuidV4(id))).toStrictEqual([true, true])
      expect(new Set(stamps.map(({ id }) => id)).size).toBe(2)
    })
  )
})
