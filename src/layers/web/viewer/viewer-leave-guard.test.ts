import { describe, expect, it } from "@effect/vitest"
import { Effect, Layer } from "effect"
import { HtmlSubscription } from "effect/ui/html"
import { HtmlPlay } from "effect/ui/html/testing"
import { TestHost } from "effect/ui/testing"
import { sampleSarif } from "../../test/runs.ts"
import { pasteBox, replyBox, show } from "./testing/locators.ts"
import { Viewer } from "./viewer.ts"

describe("Viewerでページを離れる前にブラウザの確認を出す", () => {
  const beforeUnload = "window beforeunload"

  it.effect("書きかけの返信がある間だけ、ページを離れる操作を止めてブラウザに確認させる", () => {
    const attached = new Map<string, (preventDefault: () => void) => void>()

    const pageEvents = Layer.succeed(HtmlSubscription.GlobalEvents, {
      listen: (target, event, _options, listener) => {
        attached.set(`${target} ${event}`, (preventDefault) => {
          listener({}, preventDefault)
        })

        return () => {
          attached.delete(`${target} ${event}`)
        }
      }
    })

    return Effect.gen(function* () {
      const play = yield* HtmlPlay.make(Viewer, { language: "ja" })
      yield* play.type(pasteBox, sampleSarif)
      yield* play.click(show)
      expect([...attached.keys()]).toStrictEqual([])

      yield* play.type(replyBox, "書きかけ")
      expect([...attached.keys()]).toStrictEqual([beforeUnload])

      const prevented: Array<string> = []
      attached.get(beforeUnload)?.(() => {
        prevented.push(beforeUnload)
      })
      expect(prevented).toStrictEqual([beforeUnload])

      yield* play.type(replyBox, "")
      expect([...attached.keys()]).toStrictEqual([])
    }).pipe(Effect.scoped, Effect.provide(Layer.merge(TestHost.layer(), pageEvents)))
  })
})
