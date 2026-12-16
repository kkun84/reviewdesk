import { Schema } from "effect"
import { Html } from "effect/ui/html"
import { Skin } from "./skin.ts"
import { Language } from "./texts.ts"
import { ViewerMessage, ViewerModel } from "./viewer-model.ts"

export const ViewerDef = Html.component({
  name: "SwarmReviewViewer",
  props: Schema.Struct({ language: Language, skin: Skin }),
  model: ViewerModel,
  message: ViewerMessage
})
