import { Context, Effect, Layer, Ref } from "effect"
import { ReviewBoardApi, type ApiReply, type ApiRequest } from "../../services/ports.ts"

export class SentRequests extends Context.Service<SentRequests, { readonly read: Effect.Effect<ReadonlyArray<ApiRequest>> }>()(
  "swarm-review/layers/test/review-board/SentRequests"
) {}

const NOT_FOUND: ApiReply = { status: 404, text: JSON.stringify({ stat: "fail", err: { code: 100, msg: "Object does not exist" } }) }

type Route = ApiReply | ReadonlyArray<ApiReply>

const keyOf = (request: ApiRequest): string => `${request.method} ${request.path}`

const replyAt = (route: Route | undefined, calls: number): ApiReply => {
  if (route === undefined) return NOT_FOUND

  return "status" in route ? route : (route[Math.min(calls, route.length - 1)] ?? NOT_FOUND)
}

export const reviewBoardApiLayer = (routes: Readonly<Record<string, Route>>): Layer.Layer<ReviewBoardApi | SentRequests> =>
  Layer.unwrap(
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<ApiRequest>>([])

      return Layer.mergeAll(
        Layer.succeed(ReviewBoardApi, {
          send: (request) =>
            Ref.getAndUpdate(sent, (current) => [...current, request]).pipe(
              Effect.map((before) => replyAt(routes[keyOf(request)], before.filter((earlier) => keyOf(earlier) === keyOf(request)).length))
            )
        }),
        Layer.succeed(SentRequests, { read: Ref.get(sent) })
      )
    })
  )
