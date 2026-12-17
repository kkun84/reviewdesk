import { Result } from "effect"
import { isUtcDateTime, UTC_DATE_TIME_EXPECTED } from "./json-reader.ts"

export const FINDING_STATES = ["open", "completed", "not_planned"] as const

export type FindingState = (typeof FINDING_STATES)[number]

export const AUTHOR_KINDS = ["person", "agent"] as const

export type AuthorKind = (typeof AUTHOR_KINDS)[number]

export const RESPONSE_ACTION_KINDS = ["comment", "complete", "reopen", "dismiss"] as const

export type ResponseActionKind = (typeof RESPONSE_ACTION_KINDS)[number]

declare const brand: unique symbol

type Branded<A, Name extends string> = A & { readonly [brand]: Name }

type UtcTime = Branded<string, "UtcTime">

type NonEmptyText = Branded<string, "NonEmptyText">

const isUtcTime = (text: string): text is UtcTime => isUtcDateTime(text)

const isNonEmptyText = (text: string): text is NonEmptyText => text.trim() !== ""

interface PersonAuthor {
  readonly kind: "person"
  readonly name: NonEmptyText
}

interface AgentAuthor {
  readonly kind: "agent"
  readonly name: NonEmptyText
}

type ReplyAuthor = PersonAuthor | AgentAuthor

interface Written {
  readonly time: UtcTime
}

interface CommentReply extends Written {
  readonly action: "comment"
  readonly author: ReplyAuthor
  readonly text: NonEmptyText
}

interface CompleteReply extends Written {
  readonly action: "complete"
  readonly author: ReplyAuthor
  readonly text: string
}

interface ReopenReply extends Written {
  readonly action: "reopen"
  readonly author: ReplyAuthor
  readonly text: string
}

interface DismissReply extends Written {
  readonly action: "dismiss"
  readonly author: PersonAuthor
  readonly reason: NonEmptyText
}

export type Reply = CommentReply | CompleteReply | ReopenReply | DismissReply

export const ACTION_STATES = {
  comment: undefined,
  complete: "completed",
  reopen: "open",
  dismiss: "not_planned"
} as const satisfies Readonly<Record<ResponseActionKind, FindingState | undefined>>

export const ALLOWED_RESPONSE_ACTIONS = {
  open: ["comment", "complete", "dismiss"],
  completed: ["comment", "reopen"],
  not_planned: ["comment", "reopen"]
} as const satisfies Readonly<Record<FindingState, ReadonlyArray<ResponseActionKind>>>

export const ALLOWED_ACTOR_ACTIONS = {
  person: ["comment", "complete", "reopen", "dismiss"],
  agent: ["comment", "complete", "reopen"]
} as const satisfies Readonly<Record<AuthorKind, ReadonlyArray<ResponseActionKind>>>

export const TEXT_REQUIRED_ACTIONS = ["comment", "dismiss"] as const satisfies ReadonlyArray<ResponseActionKind>

const isAmong = (actions: ReadonlyArray<ResponseActionKind>, action: ResponseActionKind): boolean => actions.includes(action)

export const allowedActions = (state: FindingState): ReadonlyArray<ResponseActionKind> => ALLOWED_RESPONSE_ACTIONS[state]

export const requiresText = (action: ResponseActionKind): boolean => isAmong(TEXT_REQUIRED_ACTIONS, action)

export const replyText = (reply: Reply): string => (reply.action === "dismiss" ? reply.reason : reply.text)

export const replyState = (reply: Reply): FindingState | undefined => ACTION_STATES[reply.action]

export const actionOfState = (state: FindingState | undefined): ResponseActionKind =>
  RESPONSE_ACTION_KINDS.find((action) => ACTION_STATES[action] === state) ?? "comment"

export type ReplyValidationError =
  | { readonly kind: "InvalidTime"; readonly time: string }
  | { readonly kind: "EmptyAuthor" }
  | { readonly kind: "AgentCannotDismiss" }
  | { readonly kind: "EmptyText"; readonly action: ResponseActionKind }

interface InvalidTransition {
  readonly kind: "InvalidTransition"
  readonly from: FindingState
  readonly action: ResponseActionKind
}

export type ResponseError = ReplyValidationError | InvalidTransition

export interface AuthorInput {
  readonly name: string
  readonly kind: AuthorKind
}

export interface ResponseInput {
  readonly author: AuthorInput
  readonly action: ResponseActionKind
  readonly text: string
}

export interface ReplyInput extends ResponseInput {
  readonly time: string
}

type Stamp = (time: UtcTime) => Reply

const authorOf = (input: AuthorInput): Result.Result<ReplyAuthor, ReplyValidationError> =>
  isNonEmptyText(input.name) ? Result.succeed({ kind: input.kind, name: input.name }) : Result.fail({ kind: "EmptyAuthor" })

const contentOf = (author: ReplyAuthor, action: ResponseActionKind, text: string): Result.Result<Stamp, ReplyValidationError> => {
  if (action === "complete" || action === "reopen") return Result.succeed((time) => ({ action, time, author, text }))

  if (action === "comment") {
    return isNonEmptyText(text) ? Result.succeed((time) => ({ action, time, author, text })) : Result.fail({ kind: "EmptyText", action })
  }

  if (author.kind === "agent") return Result.fail({ kind: "AgentCannotDismiss" })

  return isNonEmptyText(text)
    ? Result.succeed((time) => ({ action, time, author, reason: text }))
    : Result.fail({ kind: "EmptyText", action })
}

const draftOf = (input: ResponseInput): Result.Result<Stamp, ReplyValidationError> =>
  Result.flatMap(authorOf(input.author), (author) => contentOf(author, input.action, input.text))

export const createReply = (input: ReplyInput): Result.Result<Reply, ReplyValidationError> => {
  const { time } = input

  return isUtcTime(time) ? Result.map(draftOf(input), (stamp) => stamp(time)) : Result.fail({ kind: "InvalidTime", time })
}

const transitionFrom = (state: FindingState, action: ResponseActionKind): Result.Result<void, InvalidTransition> =>
  isAmong(allowedActions(state), action) ? Result.void : Result.fail({ kind: "InvalidTransition", from: state, action })

export const canRespond = (state: FindingState, input: ResponseInput): boolean =>
  Result.isSuccess(draftOf(input)) && Result.isSuccess(transitionFrom(state, input.action))

export const respondToFinding = (state: FindingState, input: ReplyInput): Result.Result<Reply, ResponseError> =>
  Result.flatMap(createReply(input), (reply) => Result.map(transitionFrom(state, reply.action), () => reply))

const reachable = (state: FindingState): string =>
  allowedActions(state)
    .flatMap((action) => {
      const next = ACTION_STATES[action]

      return next === undefined ? [] : [next]
    })
    .join("、")

const transitionMessage = ({ from }: InvalidTransition): string => `状態が${from}の指摘の状態は、${reachable(from)}にだけ変えられます`

export const responseErrorMessage = (error: ResponseError): string => {
  if (error.kind === "InvalidTime") return `${UTC_DATE_TIME_EXPECTED}(${error.time})`

  if (error.kind === "EmptyAuthor") return "書いた人の名前が空です"

  if (error.kind === "AgentCannotDismiss") {
    return "エージェントの返信では、状態をnot_plannedにできません。予定なしとしてクローズすると決めるのは利用者だけです"
  }

  if (error.kind === "EmptyText") {
    return error.action === "dismiss" ? "予定なしとしてクローズする理由が空です" : "状態を変えない返信の文が空です"
  }

  return transitionMessage(error)
}
