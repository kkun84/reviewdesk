import { DateTime, Effect, Schedule, Stream } from "effect"
import { Subscription } from "effect/ui"
import { HtmlSubscription } from "effect/ui/html"
import { ViewerMessage, isLoaded, type Model } from "../viewer-model.ts"
import { activeTab } from "./state.ts"

const Clock = Subscription.make(
  "swarm-review/Clock",
  Stream.fromEffectSchedule(
    Effect.map(DateTime.now, (now) => ViewerMessage.Ticked({ time: DateTime.formatIso(now) })),
    Schedule.spaced("30 seconds")
  )
)

const shortcutsOf = (page: Model) => {
  const state = isLoaded(page) ? page.vscode : undefined
  const tab = state === undefined ? null : activeTab(state)

  const letters = [
    ["b", ViewerMessage.ToggledVscodeSidebar()],
    ["j", ViewerMessage.ToggledVscodePanel()]
  ] as const

  return HtmlSubscription.shortcuts([
    ...letters.flatMap(([key, message]) => [
      { key, mod: true, whileTyping: true, message },
      { key: key.toUpperCase(), mod: true, whileTyping: true, message }
    ]),
    ...(state === undefined || tab === null
      ? []
      : [{ key: "F4", ctrl: true, whileTyping: true, message: ViewerMessage.ClosedVscodeTab({ tab }) }])
  ])
}

export const vscodeSubscriptions = (page: Model) => (isLoaded(page) ? [Clock, shortcutsOf(page)] : [])
