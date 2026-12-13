import { Context, Effect, Layer, Ref } from "effect"
import { ReviewBoardApi, type ApiReply, type ApiRequest } from "../../services/ports.ts"

export class SentRequests extends Context.Service<SentRequests, { readonly read: Effect.Effect<ReadonlyArray<ApiRequest>> }>()(
  "swarm-review/layers/test/review-board/SentRequests"
) {}

const NOT_FOUND: ApiReply = { status: 404, text: JSON.stringify({ stat: "fail", err: { code: 100, msg: "Object does not exist" } }) }

export const reviewBoardApiLayer = (routes: Readonly<Record<string, ApiReply>>): Layer.Layer<ReviewBoardApi | SentRequests> =>
  Layer.unwrap(
    Effect.gen(function* () {
      const sent = yield* Ref.make<ReadonlyArray<ApiRequest>>([])

      return Layer.mergeAll(
        Layer.succeed(ReviewBoardApi, {
          send: (request) =>
            Ref.update(sent, (current) => [...current, request]).pipe(Effect.as(routes[`${request.method} ${request.path}`] ?? NOT_FOUND))
        }),
        Layer.succeed(SentRequests, { read: Ref.get(sent) })
      )
    })
  )
