import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { languageOf } from "../../layers/web/viewer/texts.ts"
import { Viewer } from "../../layers/web/viewer/viewer.ts"

const language = languageOf(navigator.language)

document.documentElement.lang = language

const root = document.querySelector<HTMLElement>("#app")

if (root !== null) {
  Layer.launch(BrowserHost.mount(Viewer, { language }, root)).pipe(Effect.runFork)
}
