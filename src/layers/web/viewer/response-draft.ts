import { Schema } from "effect"
import { canRespond, RESPONSE_ACTION_KINDS, type ResponseInput } from "../../../core/finding-response.ts"
import { stateOf, type Finding } from "../../../core/review-run.ts"

export const ResponseAction = Schema.Literals(RESPONSE_ACTION_KINDS)

export type ResponseAction = typeof ResponseAction.Type

export interface Draft {
  readonly author: string
  readonly text: string
}

export const responseOf = (draft: Draft, action: ResponseAction): ResponseInput => ({
  author: { name: draft.author.trim(), kind: "person" },
  action,
  text: draft.text.trim()
})

export const canRespondIn = (finding: Finding, draft: Draft, action: ResponseAction): boolean =>
  canRespond(stateOf(finding), responseOf(draft, action))
