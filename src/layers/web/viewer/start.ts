import { chooseSkin } from "./header.ts"
import { Reason, type H } from "./kit.ts"
import { PasteBox } from "./refs.ts"
import { SkinSwitcher, type Skin } from "./skin.ts"
import type { Texts } from "./texts.ts"
import { ViewerMessage, type Model } from "./viewer-model.ts"

const INTRO = "paste-intro"
const INVALID = "paste-invalid"

export const Start = (h: H, texts: Texts, skin: Skin, model: Extract<Model, { readonly _tag: "Empty" }>) =>
  h.main.class("start").children(
    h.div.class("start-head").children(h.h1(texts.title), SkinSwitcher(h, texts.skin, skin, chooseSkin)),
    h.div.attr("id", INTRO).children(h.p(texts.intro), h.p.class("hint").children(texts.howToCopy)),
    h.div
      .class("actions")
      .children(
        h.button.class("primary").attrs({ type: "button" }).on("click", ViewerMessage.ClickedReadClipboard()).children(texts.pasteClipboard)
      ),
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
