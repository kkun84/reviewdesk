import { Order, Result } from "effect"
import type { Anchor } from "./anchor.ts"
import { fixAnchor, type Fix } from "./fix.ts"
import { array, fail, isObject, object, parseJson, type JsonObject, type Read } from "./json-reader.ts"
import { parseSarif } from "./parse-run.ts"
import { joinPath, normalizePath } from "./paths.ts"
import { artifactContents } from "./run-view.ts"
import {
  lineSpan,
  notPlannedReason,
  replyJson,
  requiresAction,
  stateOf,
  suppressionsJson,
  type FindingState,
  type Level,
  type Artifact,
  type Finding,
  type Reply,
  type ReviewRun
} from "./review-run.ts"

const RUN = "runs[0]"

const parsed = (text: string, name: string): Read<ReviewRun> => {
  const result = parseSarif(text)

  return result.ok ? Result.succeed(result.run) : Result.fail(`${name}: ${result.reason}`)
}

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

const rewrite = (text: string, repliesAt: (at: number) => ReadonlyArray<Reply>): Read<Rewritten> =>
  Result.gen(function* () {
    const log = yield* object(yield* parseJson(text, "結果ファイル"), "結果ファイル")
    const runs = yield* array(log["runs"], "runs")
    const run = yield* object(runs[0], RUN)
    const results = yield* array(run["results"], `${RUN}.results`)

    const rewritten = yield* Result.all(
      results.map((value, at) => Result.map(object(value, `${RUN}.results[${at}]`), (result) => withReplies(result, repliesAt(at))))
    )

    const output = `${JSON.stringify({ ...log, runs: [{ ...run, results: rewritten }, ...runs.slice(1)] }, undefined, 2)}\n`

    return { text: output, run: yield* parsed(output, "書き換えた結果ファイル") }
  })

export const addReply = (text: string, guid: string, reply: Reply): Read<Rewritten> =>
  Result.gen(function* () {
    const { findings } = yield* parsed(text, "結果ファイル")
    const target = findings.findIndex((finding) => finding.guid === guid)

    if (target === -1) return yield* fail("guid", `結果ファイルにこの指摘がありません(${guid})`)

    return yield* rewrite(text, (at) => {
      const replies = findings[at]?.replies ?? []

      return at === target ? [...replies, reply] : replies
    })
  })

const BY_TIME = Order.mapInput(Order.Number, (reply: Reply) => Date.parse(reply.time))

const replyKey = (reply: Reply): string => JSON.stringify(replyJson(reply))

const mergedReplies = (local: ReadonlyArray<Reply>, incoming: ReadonlyArray<Reply>): ReadonlyArray<Reply> => {
  const known = new Set(local.map((reply) => replyKey(reply)))

  return [...local, ...incoming.filter((reply) => !known.has(replyKey(reply)))].toSorted(BY_TIME)
}

const guidsOf = (run: ReviewRun): string => run.findings.map((finding) => finding.guid).join(",")

export const mergeReplies = (local: string, incoming: string): Read<Rewritten> =>
  Result.gen(function* () {
    const base = yield* parsed(local, "手元の結果ファイル")
    const other = yield* parsed(incoming, "取り込む結果ファイル")

    if (guidsOf(base) !== guidsOf(other)) {
      return yield* fail("results", "指摘のguidの並びが違うので、別の実行の結果ファイルです")
    }

    return yield* rewrite(local, (at) => mergedReplies(base.findings[at]?.replies ?? [], other.findings[at]?.replies ?? []))
  })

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

const anchorOf = (run: ReviewRun, finding: Finding, workspaceFile: string | undefined, currents: CurrentFiles) => {
  if (workspaceFile === undefined || !currents.has(workspaceFile)) return {}

  const { startLine, endLine } = lineSpan(finding.region)

  return {
    anchor: fixAnchor(artifactContents(run, finding.artifactIndex), currents.get(workspaceFile), { startLine, endLine }, finding.fix)
  }
}

export type CurrentFiles = ReadonlyMap<string, string | undefined>

export const findingViews = (run: ReviewRun, currents: CurrentFiles = new Map()): ReadonlyArray<FindingView> =>
  run.findings.map((finding) => {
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
      ...anchorOf(run, finding, file.workspaceFile, currents)
    }
  })
