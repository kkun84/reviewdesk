import { Order, Result } from "effect"
import { array, fail, isObject, object, parseJson, type JsonObject, type Read } from "./json-reader.ts"
import { parseSarif } from "./parse-run.ts"
import { replyJson, requiresAction, suppressionsJson, type Reply, type ReviewRun } from "./review-run.ts"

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

const rewrite = (text: string, repliesAt: (at: number) => ReadonlyArray<Reply>): Read<string> =>
  Result.gen(function* () {
    const log = yield* object(yield* parseJson(text, "結果ファイル"), "結果ファイル")
    const runs = yield* array(log["runs"], "runs")
    const run = yield* object(runs[0], RUN)
    const results = yield* array(run["results"], `${RUN}.results`)

    const rewritten = yield* Result.all(
      results.map((value, at) => Result.map(object(value, `${RUN}.results[${at}]`), (result) => withReplies(result, repliesAt(at))))
    )

    const output = `${JSON.stringify({ ...log, runs: [{ ...run, results: rewritten }, ...runs.slice(1)] }, undefined, 2)}\n`
    yield* parsed(output, "書き換えた結果ファイル")

    return output
  })

export const addReply = (text: string, guid: string, reply: Reply): Read<string> =>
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

export const mergeReplies = (local: string, incoming: string): Read<string> =>
  Result.gen(function* () {
    const base = yield* parsed(local, "手元の結果ファイル")
    const other = yield* parsed(incoming, "取り込む結果ファイル")

    if (guidsOf(base) !== guidsOf(other)) {
      return yield* fail("results", "指摘のguidの並びが違うので、別の実行の結果ファイルです")
    }

    return yield* rewrite(local, (at) => mergedReplies(base.findings[at]?.replies ?? [], other.findings[at]?.replies ?? []))
  })

export const openCount = (run: ReviewRun): number => run.findings.filter((finding) => requiresAction(finding)).length
