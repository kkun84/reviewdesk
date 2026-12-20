import type { Html } from "effect/ui/html"
import { DROP_TARGET, dropFiles, FileButton, FileProblemAlert } from "./file-parts.ts"
import { TopBar } from "./header.ts"
import { Panes } from "./panes.ts"
import { parseOnce } from "./parse-once.ts"
import { Reason } from "./parts.ts"
import type { Texts } from "./texts.ts"
import { PasteBox, ViewerMessage, type Loaded, type Model } from "./viewer-model.ts"

const INTRO = "paste-intro"
const INVALID = "paste-invalid"

export const Start = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Extract<Model, { readonly _tag: "Empty" }>) =>
  h.div
    .class("drop-area")
    .dropTarget(DROP_TARGET)
    .on("drop", dropFiles)
    .children(
      h.main.class("start").children(
        h.h1(texts.title),
        h.div.attr("id", INTRO).children(h.p(texts.intro), h.p.class("hint").children(texts.dropHint, " ", texts.howToCopy)),
        h.div
          .class("actions")
          .children(
            FileButton(h, texts.chooseFile, "open", true),
            h.button.attrs({ type: "button" }).on("click", ViewerMessage.ClickedReadClipboard()).children(texts.pasteClipboard)
          ),
        model.fileProblem !== null && FileProblemAlert(h, texts, model.fileProblem),
        model.clipboardFailed && h.p.attr("role", "alert").children(texts.clipboardFailed),
        h.form
          .class("paste")
          .on("submit", ViewerMessage.SubmittedPaste())
          .children(
            h.label(
              texts.pasteLabel,
              h.textarea
                .ref(PasteBox)
                .attrs({
                  rows: "8",
                  spellcheck: "false",
                  autocomplete: "off",
                  autocapitalize: "off",
                  "aria-describedby": model.invalid === null ? INTRO : `${INVALID} ${INTRO}`,
                  "aria-invalid": model.invalid === null ? undefined : "true"
                })
                .value(model.pasted)
                .on("input", ({ value }) => ViewerMessage.UpdatedPaste({ text: value }))
            ),
            model.invalid !== null && h.p.attrs({ id: INVALID, role: "alert" }).children(texts.invalid, Reason(h, model.invalid)),
            h.div.class("actions").children(
              h.button
                .attrs({ type: "submit" })
                .disabled(model.pasted.trim() === "")
                .children(texts.showPasted)
            )
          )
      )
    )

export const Review = (h: Html.H<typeof ViewerMessage.Type>, texts: Texts, model: Loaded) => {
  const parsed = parseOnce(model.text)

  if (!parsed.ok) return h.p.attr("role", "alert").children(texts.invalid, Reason(h, parsed.reason))

  return h.div
    .class("shell")
    .dropTarget(DROP_TARGET)
    .on("drop", dropFiles)
    .children(TopBar(h, texts, parsed.run, model), Panes(h, texts, parsed.run, model))
}
