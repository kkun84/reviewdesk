import type { View } from "effect/ui"
import { copiedNotice, CopyFailed, DiscardActions } from "../header.ts"
import { CopyTarget, MenuEntry as MenuEntryRef, Reason, ViewerMessage, type H, type Loaded, type Message, type Texts } from "../kit.ts"
import { Codicon } from "./icon.ts"
import { enabledCount, runMenu, type MenuItem } from "./menus.ts"

const MENU_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp", "Home", "End", "Escape", "Tab"])

const Menu = (h: H, texts: Texts, loaded: Loaded) => {
  const { menu } = loaded.vscode

  if (menu === null) return null

  const items = runMenu(texts)
  const count = enabledCount(items)
  let index = -1

  return h.div
    .class("vs-context-view")
    .style({ left: `${Math.max(0, menu.x)}px`, top: `${Math.max(0, menu.y)}px` })
    .children(
      h.div
        .class("monaco-menu")
        .attrs({ role: "menu", "aria-label": texts.vscode.menu })
        .children(
          items.map((item: MenuItem, at) => {
            if (item === "separator") return h.div.key(`separator-${at}`).class("vs-menu-separator").attr("role", "separator")

            index += 1
            const position = index

            return h.button
              .key(`item-${at}`)
              .ref(MenuEntryRef.at(position))
              .class("vs-menu-item")
              .attrs({ type: "button", role: "menuitem", tabindex: "-1" })
              .on("click", item.message)
              .on(
                "keydown",
                ({ key }) => (MENU_KEYS.has(key) ? ViewerMessage.PressedVscodeMenuKey({ key, at: position, count }) : undefined),
                { preventDefault: true }
              )
              .children(h.span.class("vs-menu-label").children(item.label))
          })
        )
    )
}

const Dialog = (h: H, texts: Texts, loaded: Loaded) =>
  h.dialog
    .class("vs-dialog")
    .modal(loaded.discarding)
    .attrs({ "aria-labelledby": "vs-dialog-message" })
    .on("cancel", ViewerMessage.ClickedKeep())
    .children(
      loaded.discarding
        ? [
            h.div
              .class("vs-dialog-toolbar")
              .children(
                h.button
                  .class("vs-action-label")
                  .attrs({ type: "button", "aria-label": texts.vscode.close, title: texts.vscode.close })
                  .on("click", ViewerMessage.ClickedKeep())
                  .children(Codicon(h, "close"))
              ),
            h.div
              .class("vs-dialog-message-row")
              .children(
                Codicon(h, "warning", "vs-dialog-icon"),
                h.p.attrs({ id: "vs-dialog-message", role: "alert" }).children(texts.discardQuestion)
              ),
            DiscardActions(h, texts)
          ]
        : []
    )

const Toast = (
  h: H,
  texts: Texts,
  icon: "info" | "error",
  body: View.Children<Message, never>,
  close: Message,
  actions: View.Children<Message, never> = []
) =>
  h.div
    .class("vs-toast")
    .attr("role", icon === "error" ? "alert" : "status")
    .children(
      h.div
        .class("vs-toast-row")
        .children(
          Codicon(h, icon, `vs-toast-icon vs-toast-${icon}`),
          h.div.class("vs-toast-message").children(body),
          h.button
            .class("vs-action-label")
            .attrs({ type: "button", "aria-label": texts.vscode.clearNotification, title: texts.vscode.clearNotification })
            .on("click", close)
            .children(Codicon(h, "close"))
        ),
      actions.length === 0 ? null : h.div.class("vs-toast-actions").children(actions)
    )

const Toasts = (h: H, texts: Texts, loaded: Loaded) =>
  h.div
    .class("vs-toasts")
    .attr("aria-label", texts.vscode.notifications)
    .children(
      loaded.failure === null
        ? null
        : Toast(h, texts, "error", [texts.respondFailed, Reason(h, loaded.failure)], ViewerMessage.ClosedNotice()),
      loaded.copy?.result === "failed" ? Toast(h, texts, "error", [CopyFailed(h, texts, loaded)], ViewerMessage.ClosedNotice()) : null,
      loaded.unsaved && !loaded.vscode.dismissed
        ? Toast(h, texts, "info", [texts.notSaved], ViewerMessage.DismissedVscodeUnsaved(), [
            h.button
              .class("vs-button")
              .attrs({ type: "button" })
              .on("click", ViewerMessage.ClickedCopy({ target: CopyTarget.Result() }))
              .children(texts.vscode.copyResult)
          ])
        : null,
      h.p.class("sr").attr("role", "status").children(copiedNotice(texts, loaded))
    )

export const Overlays = (h: H, texts: Texts, loaded: Loaded) => [Menu(h, texts, loaded), Dialog(h, texts, loaded), Toasts(h, texts, loaded)]
