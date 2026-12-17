import { Order, Result } from "effect"
import { createAnchor, type Anchor, type LineAnchor } from "./anchor.ts"
import { fixAnchorWith, type Fix } from "./fix.ts"
import { array, fail, isObject, object, parseJson, type JsonObject, type Read } from "./json-reader.ts"
import {
  respondToFinding,
  responseErrorMessage,
  type FindingState,
  type Reply,
  type ReplyInput,
  type ResponseError
} from "./finding-response.ts"
import { readRun } from "./parse-run.ts"
import { joinPath, normalizePath } from "./paths.ts"
import { artifactContents } from "./run-view.ts"
import {
  lineSpan,
  notPlannedReason,
  replyJson,
  requiresAction,
  stateOf,
  suppressionsJson,
  type Level,
  type Artifact,
  type Finding,
  type ReviewRun
} from "./review-run.ts"

const RUN = "runs[0]"

interface ParsedLog {
  readonly log: JsonObject
  readonly run: ReviewRun
}

export const parseRunLog = (text: string): Read<ParsedLog> =>
  Result.gen(function* () {
    const log = yield* object(yield* parseJson(text, "結果ファイル"), "結果ファイル")
    const run = yield* readRun(log)

    return { log, run }
  })

const parsedLog = (text: string, name: string): Read<ParsedLog> => Result.mapError(parseRunLog(text), (reason) => `${name}: ${reason}`)

const withReplies = (result: JsonObject, replies: ReadonlyArray<Reply>): JsonObject => {
  const suppressions = suppressionsJson({ replies })

  if (replies.length === 0) return { ...result, suppressions }

  const properties = isObject(result["properties"]) ? result["properties"] : {}
  const reviewRun = isObject(properties["reviewRun"]) ? properties["reviewRun"] : {}

  return {
    ...result,
    suppressions,
    properties: { ...properties, reviewRun: { ...reviewRun, replies: replies.map((reply) => replyJson(reply)) } }
  }
}

interface Rewritten {
  readonly text: string
  readonly run: ReviewRun
}

const rewrite = (log: JsonObject, base: ReviewRun, repliesAt: (at: number) => ReadonlyArray<Reply>): Read<Rewritten> =>
  Result.gen(function* () {
    const runs = yield* array(log["runs"], "runs")
    const run = yield* object(runs[0], RUN)
    const results = yield* array(run["results"], `${RUN}.results`)
    const updatedFindings = base.findings.map((finding, at) => ({ ...finding, replies: repliesAt(at) }))

    const rewritten = yield* Result.all(
      results.map((value, at) =>
        Result.map(object(value, `${RUN}.results[${at}]`), (result) => withReplies(result, updatedFindings[at]?.replies ?? []))
      )
    )

    const output = `${JSON.stringify({ ...log, runs: [{ ...run, results: rewritten }, ...runs.slice(1)] }, undefined, 2)}\n`

    return { text: output, run: { ...base, findings: updatedFindings } }
  })

export type ReplyFailure = { readonly kind: "InvalidResult"; readonly reason: string } | ResponseError

const invalidResult = <A>(read: Read<A>): Result.Result<A, ReplyFailure> =>
  Result.mapError(read, (reason) => ({ kind: "InvalidResult", reason }))

export const replyFailureMessage = (failure: ReplyFailure): string =>
  failure.kind === "InvalidResult" ? failure.reason : responseErrorMessage(failure)

interface Added extends Rewritten {
  readonly reply: Reply
}

export const addReply = (text: string, guid: string, input: ReplyInput): Result.Result<Added, ReplyFailure> =>
  Result.gen(function* () {
    const { log, run } = yield* invalidResult(parseRunLog(text))
    const target = run.findings.findIndex((finding) => finding.guid === guid)
    const finding = run.findings[target]

    if (finding === undefined) return yield* invalidResult(fail("guid", `結果ファイルにこの指摘がありません(${guid})`))

    const reply = yield* respondToFinding(stateOf(finding), input)

    const rewritten = yield* invalidResult(
      rewrite(log, run, (at) => (at === target ? [...finding.replies, reply] : (run.findings[at]?.replies ?? [])))
    )

    return { ...rewritten, reply }
  })

const BY_TIME = Order.mapInput(Order.Number, (reply: Reply) => Date.parse(reply.time))

const replyKey = (reply: Reply): string => JSON.stringify(replyJson(reply))

const mergedReplies = (local: ReadonlyArray<Reply>, incoming: ReadonlyArray<Reply>): ReadonlyArray<Reply> => {
  const known = new Set(local.map((reply) => replyKey(reply)))

  return [...local, ...incoming.filter((reply) => !known.has(replyKey(reply)))].toSorted(BY_TIME)
}

const guidsOf = (run: ReviewRun): string => run.findings.map((finding) => finding.guid).join(",")

export const mergeParsedReplies = (base: ParsedLog, incoming: string): Read<Rewritten> =>
  Result.gen(function* () {
    const other = yield* parsedLog(incoming, "取り込む結果ファイル")

    if (guidsOf(base.run) !== guidsOf(other.run)) {
      return yield* fail("results", "指摘のguidの並びが違うので、別の実行の結果ファイルです")
    }

    return yield* rewrite(base.log, base.run, (at) =>
      mergedReplies(base.run.findings[at]?.replies ?? [], other.run.findings[at]?.replies ?? [])
    )
  })

export const mergeReplies = (local: string, incoming: string): Read<Rewritten> =>
  Result.flatMap(parsedLog(local, "手元の結果ファイル"), (base) => mergeParsedReplies(base, incoming))

export const openCount = (run: ReviewRun): number => run.findings.filter((finding) => requiresAction(finding)).length

export interface FindingView {
  readonly guid: string
  readonly file: string
  readonly workspaceFile?: string
  readonly startLine: number
  readonly endLine: number
  readonly criterion: string
  readonly level: Level
  readonly message: string
  readonly state: FindingState
  readonly reason?: string
  readonly requiresAction: boolean
  readonly fix?: Fix
  readonly replies: ReadonlyArray<Reply>
  readonly anchor?: Anchor
}

export const workspaceFileOf = (run: ReviewRun, path: string): string | undefined => {
  if (run.kind === "paths") return path

  const tree = run.diff.after.workingTree

  return tree === undefined ? undefined : normalizePath(joinPath(tree, path))
}

const fileOf = (run: ReviewRun, artifact: Artifact | undefined) => {
  const path = artifact?.path ?? ""
  const workspaceFile = workspaceFileOf(run, path)

  return { file: path, ...(workspaceFile === undefined ? {} : { workspaceFile }) }
}

const anchorOf = (
  run: ReviewRun,
  finding: Finding,
  workspaceFile: string | undefined,
  currents: CurrentFiles,
  matchers: Map<number, LineAnchor>
) => {
  if (workspaceFile === undefined || !currents.has(workspaceFile)) return {}

  const existing = matchers.get(finding.artifactIndex)
  const matcher = existing ?? createAnchor(artifactContents(run, finding.artifactIndex), currents.get(workspaceFile))

  if (existing === undefined) matchers.set(finding.artifactIndex, matcher)

  return {
    anchor: fixAnchorWith(matcher, lineSpan(finding.region), finding.fix)
  }
}

export type CurrentFiles = ReadonlyMap<string, string | undefined>

export const findingViews = (run: ReviewRun, currents: CurrentFiles = new Map()): ReadonlyArray<FindingView> => {
  const matchers = new Map<number, LineAnchor>()

  return run.findings.map((finding) => {
    const reason = notPlannedReason(finding)
    const file = fileOf(run, run.artifacts[finding.artifactIndex])

    return {
      guid: finding.guid,
      ...file,
      ...lineSpan(finding.region),
      criterion: finding.criterionId,
      level: finding.level,
      message: finding.message,
      state: stateOf(finding),
      ...(reason === undefined ? {} : { reason }),
      requiresAction: requiresAction(finding),
      ...(finding.fix === undefined ? {} : { fix: finding.fix }),
      replies: finding.replies,
      ...anchorOf(run, finding, file.workspaceFile, currents, matchers)
    }
  })
}
