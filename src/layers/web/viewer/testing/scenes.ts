import { Effect } from "effect"
import { HtmlCommand } from "effect/ui/html"
import { HtmlScene } from "effect/ui/html/testing"
import { CHOSEN_NAME, CHOSEN_TEXT, pickedFile } from "../../../test/viewer-files.ts"
import { ReadResultFile } from "../viewer-commands.ts"
import { ViewerMessage } from "../viewer-model.ts"
import { Viewer } from "../viewer.ts"
import { chooseFile, focused, pasteBox, show } from "./locators.ts"

export const startScene = HtmlScene.make(Viewer, { language: "ja" })

export const pastedScene = (text: string) =>
  Effect.map(startScene, (s) => s.type(pasteBox, text).click(show).resolve(HtmlCommand.Focus, focused))

export const chosenScene = (text: string = CHOSEN_TEXT) =>
  Effect.map(startScene, (s) =>
    s
      .change(chooseFile, { files: [pickedFile] })
      .resolve(ReadResultFile, ViewerMessage.ReadFile({ name: CHOSEN_NAME, text, purpose: "open" }))
      .resolve(HtmlCommand.Focus, focused)
  )
