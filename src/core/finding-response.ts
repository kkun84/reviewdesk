import { Order, Result } from "effect"
import { isUtcDateTime, UTC_DATE_TIME_EXPECTED } from "./json-reader.ts"
import { isUuidV4, UUID_V4_EXPECTED } from "./uuid.ts"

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

type ReplyId = Branded<string, "ReplyId">

const isReplyId = (text: string): text is ReplyId => isUuidV4(text)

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

interface ReplyVersion {
  readonly time: UtcTime
  readonly text: string
}

interface Written {
  readonly id: ReplyId
  readonly time: UtcTime
  readonly versions?: ReadonlyArray<ReplyVersion>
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

export const replyId = (reply: Reply): string => reply.id

const BY_TIME_AND_ID: Order.Order<Reply> = Order.combine(
  Order.mapInput(Order.Number, (reply: Reply) => Date.parse(reply.time)),
  Order.mapInput(Order.String, (reply: Reply) => reply.id)
)

export const sortReplies = (replies: ReadonlyArray<Reply>): ReadonlyArray<Reply> => replies.toSorted(BY_TIME_AND_ID)

export const actionOfState = (state: FindingState | undefined): ResponseActionKind =>
  RESPONSE_ACTION_KINDS.find((action) => ACTION_STATES[action] === state) ?? "comment"

export type ReplyValidationError =
  | { readonly kind: "InvalidId"; readonly id: string }
  | { readonly kind: "InvalidTime"; readonly time: string }
  | { readonly kind: "EmptyAuthor" }
  | { readonly kind: "AgentCannotDismiss" }
  | { readonly kind: "EmptyText"; readonly action: ResponseActionKind }

interface InvalidTransition {
  readonly kind: "InvalidTransition"
  readonly from: FindingState
  readonly action: ResponseActionKind
}

interface BeforeLastReply {
  readonly kind: "BeforeLastReply"
  readonly time: string
  readonly last: string
}

interface BeforeLastEdit {
  readonly kind: "BeforeLastEdit"
  readonly time: string
  readonly last: string
}

interface NotAuthor {
  readonly kind: "NotAuthor"
  readonly author: string
}

interface VersionsMismatch {
  readonly kind: "VersionsMismatch"
}

type VersionProblem = Extract<ReplyValidationError, { readonly kind: "InvalidTime" | "EmptyText" }> | BeforeLastEdit

type EditError = ReplyValidationError | BeforeLastEdit | NotAuthor

export type ResponseError = InvalidTransition | BeforeLastReply | EditError | VersionsMismatch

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
  readonly id: string
  readonly time: string
}

type Stamp = (written: Written) => Reply

const authorOf = (input: AuthorInput): Result.Result<ReplyAuthor, ReplyValidationError> =>
  isNonEmptyText(input.name) ? Result.succeed({ kind: input.kind, name: input.name }) : Result.fail({ kind: "EmptyAuthor" })

const contentOf = (author: ReplyAuthor, action: ResponseActionKind, text: string): Result.Result<Stamp, ReplyValidationError> => {
  if (action === "complete" || action === "reopen") return Result.succeed((written) => ({ action, ...written, author, text }))

  if (action === "comment") {
    return isNonEmptyText(text)
      ? Result.succeed((written) => ({ action, ...written, author, text }))
      : Result.fail({ kind: "EmptyText", action })
  }

  if (author.kind === "agent") return Result.fail({ kind: "AgentCannotDismiss" })

  return isNonEmptyText(text)
    ? Result.succeed((written) => ({ action, ...written, author, reason: text }))
    : Result.fail({ kind: "EmptyText", action })
}

const draftOf = (input: ResponseInput): Result.Result<Stamp, ReplyValidationError> =>
  Result.flatMap(authorOf(input.author), (author) => contentOf(author, input.action, input.text))

export const createReply = (input: ReplyInput): Result.Result<Reply, ReplyValidationError> => {
  const { id, time } = input

  if (!isReplyId(id)) return Result.fail({ kind: "InvalidId", id })

  return isUtcTime(time) ? Result.map(draftOf(input), (stamp) => stamp({ id, time })) : Result.fail({ kind: "InvalidTime", time })
}

const transitionFrom = (state: FindingState, action: ResponseActionKind): Result.Result<void, InvalidTransition> =>
  isAmong(allowedActions(state), action) ? Result.void : Result.fail({ kind: "InvalidTransition", from: state, action })

export const canRespond = (state: FindingState, input: ResponseInput): boolean =>
  Result.isSuccess(draftOf(input)) && Result.isSuccess(transitionFrom(state, input.action))

export const respondToFinding = (state: FindingState, input: ReplyInput): Result.Result<Reply, ResponseError> =>
  Result.flatMap(createReply(input), (reply) => Result.map(transitionFrom(state, reply.action), () => reply))

export const appendReply = (replies: ReadonlyArray<Reply>, reply: Reply): Result.Result<ReadonlyArray<Reply>, BeforeLastReply> => {
  const last = sortReplies(replies).at(-1)

  return last === undefined || Date.parse(last.time) <= Date.parse(reply.time)
    ? Result.succeed([...replies, reply])
    : Result.fail({ kind: "BeforeLastReply", time: reply.time, last: last.time })
}

export const versionsOf = (reply: Reply): ReadonlyArray<ReplyVersion> => reply.versions ?? [{ time: reply.time, text: replyText(reply) }]

const lastWritten = (reply: Reply): UtcTime => versionsOf(reply).at(-1)?.time ?? reply.time

interface VersionInput {
  readonly time: string
  readonly text: string
}

const checkVersion = (reply: Reply, last: UtcTime, { time, text }: VersionInput): Result.Result<ReplyVersion, VersionProblem> => {
  if (!isUtcTime(time)) return Result.fail({ kind: "InvalidTime", time })

  if (requiresText(reply.action) && !isNonEmptyText(text)) return Result.fail({ kind: "EmptyText", action: reply.action })

  return Date.parse(time) < Date.parse(last) ? Result.fail({ kind: "BeforeLastEdit", time, last }) : Result.succeed({ time, text })
}

interface InvalidVersion {
  readonly at: number
  readonly error: VersionProblem
}

export const readVersions = (reply: Reply, inputs: ReadonlyArray<VersionInput>): Result.Result<Reply, InvalidVersion | VersionsMismatch> =>
  Result.gen(function* () {
    const versions: Array<ReplyVersion> = []

    for (const [at, input] of inputs.entries()) {
      const checked = checkVersion(reply, versions.at(-1)?.time ?? reply.time, input)
      versions.push(yield* Result.mapError(checked, (error): InvalidVersion => ({ at, error })))
    }

    const matches = versions.length > 1 && versions[0]?.time === reply.time && versions.at(-1)?.text === replyText(reply)

    return matches ? { ...reply, versions } : yield* Result.fail<VersionsMismatch>({ kind: "VersionsMismatch" })
  })

export const isWrittenBy = (reply: Reply, author: AuthorInput): boolean =>
  reply.author.kind === author.kind && reply.author.name === author.name

export interface ReplyEditInput {
  readonly editor: AuthorInput
  readonly time: string
  readonly text: string
}

export const editReply = (reply: Reply, { editor, time, text }: ReplyEditInput): Result.Result<Reply, EditError> => {
  const last = lastWritten(reply)

  if (!isWrittenBy(reply, editor)) return Result.fail({ kind: "NotAuthor", author: reply.author.name })

  if (text === replyText(reply)) return Result.succeed(reply)

  if (!isUtcTime(time)) return Result.fail({ kind: "InvalidTime", time })

  if (Date.parse(time) <= Date.parse(last)) return Result.fail({ kind: "BeforeLastEdit", time, last })

  return Result.map(contentOf(reply.author, reply.action, text), (stamp) =>
    stamp({ id: reply.id, time: reply.time, versions: [...versionsOf(reply), { time, text }] })
  )
}

const versionKey = ({ time, text }: ReplyVersion): string => JSON.stringify([time, text])

const BY_TIME_AND_TEXT: Order.Order<ReplyVersion> = Order.combine(
  Order.mapInput(Order.Number, (version: ReplyVersion) => Date.parse(version.time)),
  Order.mapInput(Order.String, versionKey)
)

const originalKey = (reply: Reply): string =>
  JSON.stringify([reply.id, reply.author.kind, reply.author.name, reply.action, versionsOf(reply)[0]])

export const mergeVersions = (left: Reply, right: Reply): Reply | undefined => {
  if (originalKey(left) !== originalKey(right)) return undefined

  const union = new Map([...versionsOf(left), ...versionsOf(right)].map((version) => [versionKey(version), version]))
  const versions = [...union.values()].toSorted(BY_TIME_AND_TEXT)

  if (versions.length === 1) return left

  return Result.getOrUndefined(
    Result.map(contentOf(left.author, left.action, versions.at(-1)?.text ?? replyText(left)), (stamp) =>
      stamp({ id: left.id, time: left.time, versions })
    )
  )
}

const reachable = (state: FindingState): string =>
  allowedActions(state)
    .flatMap((action) => {
      const next = ACTION_STATES[action]

      return next === undefined ? [] : [next]
    })
    .join("、")

const transitionMessage = ({ from }: InvalidTransition): string => `状態が${from}の指摘は、${reachable(from)}にだけ変えられます`

export const responseErrorMessage = (error: ResponseError): string => {
  if (error.kind === "InvalidId") return `${UUID_V4_EXPECTED}(${error.id})`

  if (error.kind === "InvalidTime") return `${UTC_DATE_TIME_EXPECTED}(${error.time})`

  if (error.kind === "EmptyAuthor") return "書いた人の名前が空です"

  if (error.kind === "AgentCannotDismiss") {
    return "エージェントの返信では、状態をnot_plannedにできません。予定なしとしてクローズすると決めるのは利用者だけです"
  }

  if (error.kind === "EmptyText") {
    return error.action === "dismiss" ? "予定なしとしてクローズする理由が空です" : "状態を変えない返信の文が空です"
  }

  if (error.kind === "BeforeLastReply") {
    return `返信の時刻(${error.time})が、この指摘の最後の返信の時刻(${error.last})より前です。時計が合っているかを確かめてください`
  }

  if (error.kind === "BeforeLastEdit") {
    return `編集の時刻(${error.time})が、この返信の最後の更新時刻(${error.last})以前です。時計が合っているかを確かめてください`
  }

  if (error.kind === "VersionsMismatch") {
    return "要素を2つ以上にし、最初のtimeUtcを返信のtimeUtcと、最後のmessage.textを返信のmessage.textと同じにしてください"
  }

  if (error.kind === "NotAuthor") return `この返信を編集できるのは、投稿した${error.author}だけです`

  return transitionMessage(error)
}
