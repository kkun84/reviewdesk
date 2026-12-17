import { Effect, Layer } from "effect"
import { BrowserHost } from "effect/ui/html"
import { Viewer } from "../../layers/web/viewer/viewer.ts"

const language = navigator.language.toLowerCase().startsWith("ja") ? "ja" : "en"

document.documentElement.lang = language

const root = document.querySelector<HTMLElement>("#app")

if (root !== null) {
  Layer.launch(BrowserHost.mount(Viewer, { language }, root)).pipe(Effect.runFork)
}
