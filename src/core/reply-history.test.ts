import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { RESPONSE_AUTHORS } from "../layers/test/response-matrix.ts"
import { replyFrom } from "../layers/test/runs.ts"
import { editReply, type Reply } from "./finding-response.ts"
import { CLOSED_HISTORY, historyOf } from "./reply-history.ts"

const author = RESPONSE_AUTHORS.person

const [FIRST, SECOND, LATEST] = ["2026-12-13T01:00:00.000Z", "2026-12-13T02:00:00.000Z", "2026-12-13T03:00:00.000Z"] as const

const edit = (reply: Reply, time: string, text: string): Reply => Result.getOrThrow(editReply(reply, { editor: author, time, text }))

const posted = replyFrom({ id: "6f9619ff-8b86-4d01-b42d-00c04fc964ff", time: FIRST, author, action: "comment", text: "1つ目。" })

const reply = edit(edit(posted, SECOND, "2つ目。"), LATEST, "3つ目。")

const shownTimes = (view: Parameters<typeof historyOf>[1]): ReadonlyArray<string> =>
  historyOf(reply, view)
    .rows.filter(({ shown }) => shown)
    .map(({ time }) => time)

describe("historyOf", () => {
  it("最初は一覧を閉じて最新の文を出し、書いた日時を新しい順に並べて、編集した回数を数える", () => {
    const history = historyOf(reply, CLOSED_HISTORY)

    expect(history).toMatchObject({ open: false, editCount: 2, pastTime: undefined, text: "3つ目。" })
    expect(history.rows.map(({ time }) => time)).toStrictEqual([LATEST, SECOND, FIRST])
  })

  it.each([
    { open: false, time: undefined, pastTime: undefined, text: "3つ目。", shown: LATEST },
    { open: true, time: undefined, pastTime: undefined, text: "3つ目。", shown: LATEST },
    { open: false, time: FIRST, pastTime: FIRST, text: "1つ目。", shown: FIRST },
    { open: true, time: FIRST, pastTime: FIRST, text: "1つ目。", shown: FIRST }
  ])("一覧の開閉($open)と選んだ日時($time)のどの組み合わせからも、片方だけを変えられる", ({ open, time, pastTime, text, shown }) => {
    const history = historyOf(reply, { open, time })

    expect(history).toMatchObject({ open, pastTime, text, toggled: { open: !open, time }, latestShown: { open } })
    expect(history.latestShown).not.toHaveProperty("time")
    expect(shownTimes({ open, time })).toStrictEqual([shown])
    expect(history.rows.map(({ view }) => view)).toStrictEqual([{ open }, { open, time: SECOND }, { open, time: FIRST }])
  })

  it("最新の日時を選んだまま新しい編集が増えても、最新の文を出す", () => {
    const edited = edit(reply, "2026-12-13T04:00:00.000Z", "4つ目。")

    expect(historyOf(edited, { open: true, time: LATEST })).toMatchObject({ pastTime: LATEST, text: "3つ目。" })
    expect(historyOf(edited, historyOf(reply, { open: true, time: FIRST }).latestShown)).toMatchObject({
      pastTime: undefined,
      text: "4つ目。"
    })
  })

  it("選んだ日時の文がなければ、最新の文を出す", () => {
    expect(historyOf(reply, { open: true, time: "2026-12-12T00:00:00.000Z" })).toMatchObject({ pastTime: undefined, text: "3つ目。" })
  })
})
