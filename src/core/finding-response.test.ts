import { Result } from "effect"
import { describe, expect, it } from "vitest"
import { ALLOWED_CASES, labeled, REFUSED_CASES, RESPONSE_AUTHORS, RESPONSE_CASES, RESPONSE_TEXT } from "../layers/test/response-matrix.ts"
import { replyFrom } from "../layers/test/runs.ts"
import {
  actionOfState,
  canRespond,
  createReply,
  editReply,
  replyState,
  replyText,
  requiresText,
  respondToFinding,
  responseErrorMessage,
  type AuthorKind,
  type FindingState,
  type Reply,
  type ReplyInput,
  type ResponseActionKind,
  type ResponseError
} from "./finding-response.ts"

const TIME = "2026-12-13T01:00:00.000Z"

const ID = "6f9619ff-8b86-4d01-b42d-00c04fc964ff"

const input = (overrides: Partial<ReplyInput>): ReplyInput => ({
  id: ID,
  time: TIME,
  author: RESPONSE_AUTHORS.person,
  action: "comment",
  text: "見た。",
  ...overrides
})

describe("createReply", () => {
  it("4種類の返信を、状態を変えない返信、完了、再オープン、予定なしの理由として作る", () => {
    const made = (["comment", "complete", "reopen", "dismiss"] as const).map((action) => Result.getOrThrow(createReply(input({ action }))))

    expect(made).toStrictEqual([
      { action: "comment", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, text: "見た。" },
      { action: "complete", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, text: "見た。" },
      { action: "reopen", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, text: "見た。" },
      { action: "dismiss", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, reason: "見た。" }
    ])
    expect(made.map((reply) => [replyState(reply), replyText(reply)])).toStrictEqual([
      [undefined, "見た。"],
      ["completed", "見た。"],
      ["open", "見た。"],
      ["not_planned", "見た。"]
    ])
  })

  it("完了と再オープンは文が空でも作り、文は書いたとおりに残す", () => {
    expect([createReply(input({ action: "complete", text: "" })), createReply(input({ action: "reopen", text: " " }))]).toStrictEqual([
      Result.succeed({ action: "complete", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, text: "" }),
      Result.succeed({ action: "reopen", id: ID, time: TIME, author: RESPONSE_AUTHORS.person, text: " " })
    ])
  })

  it("状態を変えない返信と予定なしとしてのクローズは、空白だけの文では作らない", () => {
    expect(
      [
        input({ action: "comment", text: "" }),
        input({ action: "comment", text: " \n\t" }),
        input({ action: "dismiss", text: "" }),
        input({ action: "dismiss", text: "　" })
      ].map((given) => createReply(given))
    ).toStrictEqual([
      Result.fail({ kind: "EmptyText", action: "comment" }),
      Result.fail({ kind: "EmptyText", action: "comment" }),
      Result.fail({ kind: "EmptyText", action: "dismiss" }),
      Result.fail({ kind: "EmptyText", action: "dismiss" })
    ])
  })

  it("エージェントの予定なしは、理由が空でも、空の理由より先にエージェントの誤りを返す", () => {
    expect(createReply(input({ author: RESPONSE_AUTHORS.agent, action: "dismiss", text: "" }))).toStrictEqual(
      Result.fail({ kind: "AgentCannotDismiss" })
    )
  })

  it("書いた人の名前が空白だけなら作らない", () => {
    expect(createReply(input({ author: { name: " ", kind: "person" } }))).toStrictEqual(Result.fail({ kind: "EmptyAuthor" }))
  })

  it("SARIFの日時の形でない時刻では作らない", () => {
    const times = ["2026-12-13 01:00:00", "2026-12-13T10:00:00+09:00", "2026-13-01T00:00:00Z", ""]

    expect(times.map((time) => createReply(input({ time })))).toStrictEqual(times.map((time) => Result.fail({ kind: "InvalidTime", time })))
    expect(Result.isSuccess(createReply(input({ time: "2026-12-13T01:00:00Z" })))).toBe(true)
  })

  it("小文字のUUID v4でないidでは作らず、idの誤りを時刻の誤りより先に返す", () => {
    const ids = ["6F9619FF-8B86-4D01-B42D-00C04FC964FF", "6f9619ff-8b86-1d01-b42d-00c04fc964ff"]

    expect(ids.map((id) => createReply(input({ id, time: "x" })))).toStrictEqual(ids.map((id) => Result.fail({ kind: "InvalidId", id })))
  })

  it("時刻の誤りを、名前と文の誤りより先に返す", () => {
    expect(createReply(input({ time: "x", author: { name: "", kind: "agent" }, action: "dismiss", text: "" }))).toStrictEqual(
      Result.fail({ kind: "InvalidTime", time: "x" })
    )
  })
})

describe("respondToFinding", () => {
  const TRANSITIONS: Readonly<Record<FindingState, Readonly<Record<AuthorKind, ReadonlyArray<ResponseActionKind>>>>> = {
    open: { person: ["comment", "complete", "dismiss"], agent: ["comment", "complete"] },
    completed: { person: ["comment", "reopen"], agent: ["comment", "reopen"] },
    not_planned: { person: ["comment", "reopen"], agent: ["comment", "reopen"] }
  }

  it("指摘の状態と書く人ごとに、書ける返信は決まっている", () => {
    const allowed = RESPONSE_CASES.filter(({ state, kind, action }) =>
      Result.isSuccess(respondToFinding(state, input({ author: RESPONSE_AUTHORS[kind], action, text: RESPONSE_TEXT })))
    )

    expect(allowed.map(({ state, kind, action }) => [state, kind, action])).toStrictEqual(
      Object.entries(TRANSITIONS).flatMap(([state, byKind]) =>
        Object.entries(byKind).flatMap(([kind, actions]) => actions.map((action) => [state, kind, action]))
      )
    )
  })

  it.each(labeled(ALLOWED_CASES))("%sは、許可の表で許されるので書け、指摘をその返信の状態にする", (_label, { state, kind, action }) => {
    const responded = respondToFinding(state, input({ author: RESPONSE_AUTHORS[kind], action, text: RESPONSE_TEXT }))

    expect(Result.map(responded, (reply) => reply.action)).toStrictEqual(Result.succeed(action))
    expect(canRespond(state, { author: RESPONSE_AUTHORS[kind], action, text: RESPONSE_TEXT })).toBe(true)
  })

  it.each(labeled(REFUSED_CASES))("%sは、許可の表で許されないので理由を返す", (_label, { state, kind, action, expected }) => {
    expect(respondToFinding(state, input({ author: RESPONSE_AUTHORS[kind], action, text: RESPONSE_TEXT }))).toStrictEqual(
      Result.fail(expected)
    )
    expect(canRespond(state, { author: RESPONSE_AUTHORS[kind], action, text: RESPONSE_TEXT })).toBe(false)
  })

  it("1件の返信としての誤りを、状態を移せるかより先に返す", () => {
    expect(respondToFinding("open", input({ action: "reopen", time: "x" }))).toStrictEqual(Result.fail({ kind: "InvalidTime", time: "x" }))
  })
})

describe("返信の操作と状態", () => {
  it("結果ファイルの状態から、返信の操作を決める", () => {
    const states = [undefined, "completed", "open", "not_planned"] as const

    expect(states.map((state) => actionOfState(state))).toStrictEqual(["comment", "complete", "reopen", "dismiss"])
  })

  it("文が必要なのは、状態を変えない返信と予定なしとしてのクローズだけ", () => {
    expect((["comment", "complete", "reopen", "dismiss"] as const).map((action) => requiresText(action))).toStrictEqual([
      true,
      false,
      false,
      true
    ])
  })
})

describe("responseErrorMessage", () => {
  it("エージェントが読んで直せる文にする", () => {
    const errors: ReadonlyArray<ResponseError> = [
      { kind: "InvalidId", id: "x" },
      { kind: "InvalidTime", time: "x" },
      { kind: "EmptyAuthor" },
      { kind: "AgentCannotDismiss" },
      { kind: "EmptyText", action: "comment" },
      { kind: "EmptyText", action: "dismiss" },
      { kind: "InvalidTransition", from: "open", action: "reopen" },
      { kind: "InvalidTransition", from: "completed", action: "dismiss" },
      { kind: "InvalidTransition", from: "not_planned", action: "complete" },
      { kind: "BeforeLastReply", time: "2026-12-13T00:00:00.000Z", last: TIME },
      { kind: "BeforeLastEdit", time: "2026-12-13T00:00:00.000Z", last: TIME },
      { kind: "VersionsMismatch" },
      { kind: "NotAuthor", author: "suzuki" }
    ]

    expect(errors.map((error) => responseErrorMessage(error))).toStrictEqual([
      "小文字の16進数のUUID v4(8-4-4-4-12の形式で、3つ目のグループが4で始まるもの)ではありません(x)",
      "UTCの日時(2026-12-13T07:35:03.000Zの形)ではありません(x)",
      "書いた人の名前が空です",
      "エージェントの返信では、状態をnot_plannedにできません。予定なしとしてクローズすると決めるのは利用者だけです",
      "状態を変えない返信の文が空です",
      "予定なしとしてクローズする理由が空です",
      "状態がopenの指摘は、completed、not_plannedにだけ変えられます",
      "状態がcompletedの指摘は、openにだけ変えられます",
      "状態がnot_plannedの指摘は、openにだけ変えられます",
      "返信の時刻(2026-12-13T00:00:00.000Z)が、この指摘の最後の返信の時刻(2026-12-13T01:00:00.000Z)より前です。時計が合っているかを確かめてください",
      "編集の時刻(2026-12-13T00:00:00.000Z)が、この返信の最後の更新時刻(2026-12-13T01:00:00.000Z)以前です。時計が合っているかを確かめてください",
      "要素を2つ以上にし、最初のtimeUtcを返信のtimeUtcと、最後のmessage.textを返信のmessage.textと同じにしてください",
      "この返信を編集できるのは、投稿したsuzukiだけです"
    ])
  })
})

const writtenReply = (overrides: Partial<ReplyInput> = {}): Reply => replyFrom(input(overrides))

describe("editReply", () => {
  const LATER = "2026-12-13T02:00:00.000Z"
  const LATEST = "2026-12-13T03:00:00.000Z"
  const editor = RESPONSE_AUTHORS.person
  const editedOnce = Result.getOrThrow(editReply(writtenReply(), { editor, time: LATER, text: "見て直した。" }))

  it("文を新しくし、返信の時刻と状態は変えず、投稿した時から最新までの文を、それぞれの時刻とともに古い順に並べる", () => {
    const twice = Result.getOrThrow(editReply(editedOnce, { editor, time: LATEST, text: "直した。" }))

    expect([replyText(twice), twice.time, twice.id, twice.action]).toStrictEqual(["直した。", TIME, ID, "comment"])
    expect(twice.versions).toStrictEqual([
      { time: TIME, text: "見た。" },
      { time: LATER, text: "見て直した。" },
      { time: LATEST, text: "直した。" }
    ])
    expect(writtenReply().versions).toBeUndefined()
  })

  it("予定なしとしてクローズした返信を編集すると、理由が変わる", () => {
    const dismissed = Result.getOrThrow(editReply(writtenReply({ action: "dismiss" }), { editor, time: LATER, text: "仕様どおり。" }))

    expect([replyState(dismissed), replyText(dismissed)]).toStrictEqual(["not_planned", "仕様どおり。"])
  })

  it("文が同じなら、編集したことにしない", () => {
    expect(editReply(writtenReply(), { editor, time: LATER, text: "見た。" })).toStrictEqual(Result.succeed(writtenReply()))
  })

  it("名前か、人とエージェントの別が違う人の返信は編集できない", () => {
    const others = [
      { name: "tanaka", kind: "person" },
      { name: editor.name, kind: "agent" }
    ] as const

    expect(others.map((other) => editReply(writtenReply(), { editor: other, time: LATER, text: "x" }))).toStrictEqual(
      others.map(() => Result.fail({ kind: "NotAuthor", author: editor.name }))
    )
  })

  it("文が必要な返信は空にできず、完了と再オープンの文は空にも、空からも変えられる", () => {
    expect([
      editReply(writtenReply(), { editor, time: LATER, text: " " }),
      editReply(writtenReply({ action: "dismiss" }), { editor, time: LATER, text: "" })
    ]).toStrictEqual([Result.fail({ kind: "EmptyText", action: "comment" }), Result.fail({ kind: "EmptyText", action: "dismiss" })])

    const emptied = Result.getOrThrow(editReply(writtenReply({ action: "complete" }), { editor, time: LATER, text: "" }))
    const refilled = Result.getOrThrow(editReply(emptied, { editor, time: LATEST, text: "直した。" }))
    expect([replyText(emptied), replyText(refilled)]).toStrictEqual(["", "直した。"])
  })

  it("最後に書いた時刻と同じか、それより前の時刻では編集せず、日時の形でない時刻も断る", () => {
    expect([
      editReply(writtenReply(), { editor, time: TIME, text: "x" }),
      editReply(editedOnce, { editor, time: "2026-12-13T01:30:00.000Z", text: "x" }),
      editReply(writtenReply(), { editor, time: "x", text: "x" })
    ]).toStrictEqual([
      Result.fail({ kind: "BeforeLastEdit", time: TIME, last: TIME }),
      Result.fail({ kind: "BeforeLastEdit", time: "2026-12-13T01:30:00.000Z", last: LATER }),
      Result.fail({ kind: "InvalidTime", time: "x" })
    ])
  })
})
