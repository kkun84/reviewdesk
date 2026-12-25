import { Result } from "effect"
import { addReply, editParsedReply, parseRunLog } from "../../core/replies.ts"
import { renderSarif } from "../../core/review-run.ts"
import { findingGuid, RUN_GUID, sampleSarif, toRun } from "./runs.ts"

export const CHOSEN_NAME = "20261211-081300.reviewdesk.sarif"

export const OTHER_NAME = "other.reviewdesk.sarif"

export const DEFAULT_NAME = `reviewdesk-${RUN_GUID}.reviewdesk.sarif`

export const CHOSEN_TEXT = sampleSarif

export const pickedFile = new File([sampleSarif], CHOSEN_NAME)

export const FIRST_FINDING = findingGuid(0)

export const otherSarif = renderSarif(toRun({ kind: "paths", successful: true, criteria: ["naming"], files: ["lib/util.c"], findings: [] }))

export const ofOtherRun = (text: string): string => text.replace(RUN_GUID, "0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b")

export const REPLY_TIME = "2026-12-13T01:00:00.000Z"

export const replyTo = (base: string, id: string, action: "comment" | "complete" | "dismiss", name: string, said: string): string =>
  Result.getOrThrow(addReply(base, FIRST_FINDING, { id, time: REPLY_TIME, author: { name, kind: "person" }, action, text: said })).text

export const replied = replyTo(sampleSarif, "00000201-0000-4000-8000-000000000000", "comment", "sato", "直しました。")

const REPLIED_ID = "00000201-0000-4000-8000-000000000000"

const EDIT_TIME = "2026-12-13T02:00:00.000Z"

export const editedReply = Result.getOrThrow(
  Result.flatMap(parseRunLog(replied), (parsed) =>
    editParsedReply(parsed, FIRST_FINDING, REPLIED_ID, {
      editor: { name: "sato", kind: "person" },
      time: EDIT_TIME,
      text: "名前をcountに直しました。"
    })
  )
).text

export const SECOND_FINDING = findingGuid(1)

const findingIn = (file: number, startLine: number) => ({
  criterion: 0,
  file,
  level: "warning" as const,
  message: `${startLine}行目の指摘。`,
  startLine,
  lines: 0,
  startColumn: undefined,
  width: undefined,
  fix: { description: "直す", lines: 2 }
})

export const severalSarif = renderSarif(
  toRun({
    kind: "diff",
    successful: true,
    criteria: ["naming"],
    files: ["a.c", "b.c"],
    statuses: ["modified", "modified"],
    findings: [findingIn(0, 1), findingIn(0, 2), findingIn(1, 3)]
  })
)
