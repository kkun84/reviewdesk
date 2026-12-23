import { Config, ConfigProvider, Effect, Layer, Redacted } from "effect"
import { FetchHttpClient, HttpClient, HttpClientRequest } from "effect/http"
import { MissingApiToken, ReviewBoardRequestFailed } from "../../services/errors.ts"
import { FileStore, ReviewBoardApi } from "../../services/ports.ts"
import { postToReviewBoard, type ReviewBoardPosted } from "../../services/review-board.ts"
import { valueOf, type CliOption, type CliOptions } from "./cli-args.ts"
import { workspacePath } from "./cli-paths.ts"
import { run, usage, type CliResult } from "./cli-result.ts"

export const REVIEW_BOARD_OPTIONS: ReadonlyArray<CliOption> = ["server", "review-request", "result"]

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

export const reviewBoard = (options: CliOptions, layer: Layer.Layer<FileStore>, cwd: string): Promise<CliResult<ReviewBoardOutput>> => {
  const server = valueOf(options, "server")
  const reviewRequest = valueOf(options, "review-request")
  const result = valueOf(options, "result")

  if (server === undefined || !HTTP_URL.test(server)) {
    return usage("--serverでReview BoardのURLをhttp://かhttps://で指定してください")
  }

  if (reviewRequest === undefined || !REVIEW_REQUEST.test(reviewRequest)) {
    return usage("--review-requestでレビュー依頼の番号を指定してください")
  }

  if (result === undefined) {
    return usage("--resultで結果ファイルを指定してください")
  }

  const effect = Effect.gen(function* () {
    const token = yield* Config.Redacted(TOKEN_VARIABLE).pipe(Effect.mapError(() => new MissingApiToken({ variable: TOKEN_VARIABLE })))

    return yield* postToReviewBoard({ reviewRequest: Number(reviewRequest), resultFile: workspacePath(cwd, result) }).pipe(
      Effect.provide(reviewBoardApiLayer(server, token))
    )
  }).pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv()))

  return run(effect, layer, (posted) => ({ ok: true, ...posted, url: `${withoutTrailingSlash(server)}/r/${posted.reviewRequest}/` }))
}
