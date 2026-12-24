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

interface ReplyEdit {
  readonly time: UtcTime
  readonly from: string
}

interface Written {
  readonly id: ReplyId
  readonly time: UtcTime
  readonly edits?: ReadonlyArray<ReplyEdit>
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

export type EditProblem = Extract<ReplyValidationError, { readonly kind: "InvalidTime" | "EmptyText" }> | BeforeLastEdit

type EditError = ReplyValidationError | BeforeLastEdit | NotAuthor

export type ResponseError = ReplyValidationError | InvalidTransition | BeforeLastReply | EditError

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

interface ReplyVersion {
  readonly time: UtcTime
  readonly text: string
}

const editsOf = (reply: Reply): ReadonlyArray<ReplyEdit> => reply.edits ?? []

const lastWritten = (reply: Reply): UtcTime => editsOf(reply).at(-1)?.time ?? reply.time

export const previousVersions = (reply: Reply): ReadonlyArray<ReplyVersion> =>
  editsOf(reply).map(({ from }, at, edits) => ({ time: edits[at - 1]?.time ?? reply.time, text: from }))

const originalText = (reply: Reply): string => editsOf(reply)[0]?.from ?? replyText(reply)

const editedVersions = (reply: Reply): ReadonlyArray<ReplyVersion> =>
  editsOf(reply).map(({ time }, at, edits) => ({ time, text: edits[at + 1]?.from ?? replyText(reply) }))

export interface EditInput {
  readonly time: string
  readonly from: string
}

const checkEdit = (reply: Reply, { time, from }: EditInput): Result.Result<ReplyEdit, EditProblem> => {
  if (!isUtcTime(time)) return Result.fail({ kind: "InvalidTime", time })

  if (requiresText(reply.action) && !isNonEmptyText(from)) return Result.fail({ kind: "EmptyText", action: reply.action })

  const last = lastWritten(reply)

  return Date.parse(time) < Date.parse(last) ? Result.fail({ kind: "BeforeLastEdit", time, last }) : Result.succeed({ time, from })
}

const appendEdit = (reply: Reply, edit: ReplyEdit): Reply => ({ ...reply, edits: [...editsOf(reply), edit] })

interface InvalidEdit {
  readonly at: number
  readonly error: EditProblem
}

export const withEdits = (reply: Reply, inputs: ReadonlyArray<EditInput>): Result.Result<Reply, InvalidEdit> =>
  inputs.reduce<Result.Result<Reply, InvalidEdit>>(
    (checked, input, at) =>
      Result.flatMap(checked, (edited) =>
        Result.mapBoth(checkEdit(edited, input), {
          onFailure: (error) => ({ at, error }),
          onSuccess: (edit) => appendEdit(edited, edit)
        })
      ),
    Result.succeed(reply)
  )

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
    stamp({ id: reply.id, time: reply.time, edits: [...editsOf(reply), { time, from: replyText(reply) }] })
  )
}

const versionKey = ({ time, text }: ReplyVersion): string => JSON.stringify([time, text])

const BY_TIME_AND_TEXT: Order.Order<ReplyVersion> = Order.combine(
  Order.mapInput(Order.Number, (version: ReplyVersion) => Date.parse(version.time)),
  Order.mapInput(Order.String, versionKey)
)

const originalKey = (reply: Reply): string =>
  JSON.stringify([reply.id, reply.time, reply.author.kind, reply.author.name, reply.action, originalText(reply)])

export const mergeEdits = (left: Reply, right: Reply): Reply | undefined => {
  if (originalKey(left) !== originalKey(right)) return undefined

  const versions = new Map([...editedVersions(left), ...editedVersions(right)].map((version) => [versionKey(version), version]))
  const edited = [...versions.values()].toSorted(BY_TIME_AND_TEXT)
  const newest = edited.at(-1)

  if (newest === undefined) return left

  const edits = edited.map(({ time }, at) => ({ time, from: edited[at - 1]?.text ?? originalText(left) }))

  return { ...(newest.text === replyText(left) ? left : right), edits }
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
    return `編集の時刻(${error.time})が、この返信を最後に書いた時刻(${error.last})より後ではありません。時計が合っているかを確かめてください`
  }

  if (error.kind === "NotAuthor") return `${error.author}が書いた返信は、ほかの人には編集できません`

  return transitionMessage(error)
}
