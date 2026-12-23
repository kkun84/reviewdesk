import { Config, ConfigProvider, Effect, Layer, Redacted } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { normalizePath } from "../../core/paths.ts"
import { MissingApiToken, ReviewBoardRequestFailed } from "../../services/errors.ts"
import { FileStore, ReviewBoardApi } from "../../services/ports.ts"
import { postToReviewBoard, type ReviewBoardPosted } from "../../services/review-board.ts"
import { fromCwd, run, usage, type CliResult } from "./cli-result.ts"

const TOKEN_VARIABLE = "REVIEWBOARD_API_TOKEN"
const REVIEW_REQUEST = /^[1-9]\d*$/u
const HTTP_URL = /^https?:\/\/[^/]/u

export type ReviewBoardOutput = { readonly ok: true; readonly url: string } & ReviewBoardPosted

const withoutTrailingSlash = (url: string): string => url.replace(/\/+$/u, "")

const reviewBoardApiLayer = (server: string, token: Redacted.Redacted): Layer.Layer<ReviewBoardApi> =>
  Layer.effect(
    ReviewBoardApi,
    Effect.gen(function* () {
      const client = yield* HttpClient.HttpClient
      const api = `${withoutTrailingSlash(server)}/api`

      return {
        send: (request) => {
          const plain = HttpClientRequest.make(request.method)(`${api}${request.path}`, {
            accept: request.accept,
            headers: { authorization: `token ${Redacted.value(token)}` }
          })

          return client.execute(request.form === undefined ? plain : HttpClientRequest.bodyUrlParams(plain, request.form)).pipe(
            Effect.flatMap((response) => Effect.map(response.text, (text) => ({ status: response.status, text }))),
            Effect.catchTag("HttpClientError", (error) =>
              Effect.fail(new ReviewBoardRequestFailed({ request: `${request.method} ${request.path}`, detail: error.message }))
            )
          )
        }
      }
    })
  ).pipe(Layer.provide(FetchHttpClient.layer))

export const reviewBoard = (
  server: string | undefined,
  reviewRequest: string | undefined,
  positionals: ReadonlyArray<string>,
  layer: Layer.Layer<FileStore>,
  cwd: string
): Promise<CliResult<ReviewBoardOutput>> => {
  const [given, ...extra] = positionals

  if (server === undefined || !HTTP_URL.test(server)) {
    return usage("--serverでReview BoardのURLをhttp://かhttps://で指定してください")
  }

  if (reviewRequest === undefined || !REVIEW_REQUEST.test(reviewRequest)) {
    return usage("--review-requestでレビュー依頼の番号を指定してください")
  }

  if (given === undefined || extra.length > 0) {
    return usage("review-boardには結果ファイルを1つだけ指定してください")
  }

  const effect = Effect.gen(function* () {
    const token = yield* Config.Redacted(TOKEN_VARIABLE).pipe(Effect.mapError(() => new MissingApiToken({ variable: TOKEN_VARIABLE })))

    return yield* postToReviewBoard({ reviewRequest: Number(reviewRequest), resultFile: normalizePath(fromCwd(cwd, given)) }).pipe(
      Effect.provide(reviewBoardApiLayer(server, token))
    )
  }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()))

  return run(effect, layer, (posted) => ({ ok: true, ...posted, url: `${withoutTrailingSlash(server)}/r/${posted.reviewRequest}/` }))
}
