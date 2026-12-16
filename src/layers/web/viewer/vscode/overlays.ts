import type { View } from "effect/ui"
import { copiedNotice, CopyFailed, DiscardActions } from "../header.ts"
import {
  AuthorBox,
  CopyTarget,
  MenuEntry as MenuEntryRef,
  Reason,
  ViewerMessage,
  type H,
  type Loaded,
  type Message,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { Codicon } from "./icon.ts"
import { enabledCount, menuItems, type MenuItem } from "./menus.ts"
import { QuickInput } from "./quick-input.ts"

const MENU_KEYS: ReadonlySet<string> = new Set(["ArrowDown", "ArrowUp", "Home", "End", "Escape", "Tab"])

const Menu = (h: H, texts: Texts, loaded: Loaded) => {
  const { menu } = loaded.vscode

  if (menu === null) return null

  const items = menuItems(menu.kind, texts, loaded.vscode, loaded.author)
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
              .attrs({
                type: "button",
                role: item.checked === undefined ? "menuitem" : "menuitemcheckbox",
                tabindex: "-1",
                "aria-checked": item.checked === undefined ? undefined : item.checked ? "true" : "false"
              })
              .disabled(item.message === undefined)
              .on("click", item.message ?? ViewerMessage.ClosedVscodeMenu())
              .on(
                "keydown",
                ({ key }) => (MENU_KEYS.has(key) ? ViewerMessage.PressedVscodeMenuKey({ key, at: position, count }) : undefined),
                { preventDefault: true }
              )
              .children(
                h.span.class("vs-menu-check").children(item.checked === true ? Codicon(h, "check") : null),
                h.span.class("vs-menu-label").children(item.label),
                h.span.class("vs-menu-keybinding").children(item.keybinding ?? "")
              )
          })
        )
    )
}

const Settings = (h: H, texts: Texts, loaded: Loaded) =>
  loaded.vscode.settings
    ? h.div.class("vs-modal-block").children(
        h.div
          .class("vs-modal-editor")
          .attrs({ role: "dialog", "aria-modal": "true", "aria-labelledby": "vs-settings-title" })
          .on("keydown", ({ key }) => (key === "Escape" ? ViewerMessage.ClosedVscodeSettings() : undefined))
          .children(
            h.div
              .class("vs-modal-title")
              .children(
                Codicon(h, "settings-gear"),
                h.h2.attr("id", "vs-settings-title").children(texts.vscode.settingsTitle),
                h.button
                  .class("vs-action-label")
                  .attrs({ type: "button", "aria-label": texts.vscode.close, title: texts.vscode.close })
                  .on("click", ViewerMessage.ClosedVscodeSettings())
                  .children(Codicon(h, "close"))
              ),
            h.div.class("vs-settings-body").children(
              h.div
                .class("vs-settings-search")
                .children(
                  h.span.class("vs-settings-query").children("@ext:kkun84.swarm-review"),
                  h.span.class("vs-settings-count").children(texts.vscode.settingsFound)
                ),
              h.div
                .class("vs-settings-tabs")
                .children(
                  h.span.class("vs-settings-tab active").children(texts.vscode.user),
                  h.span.class("vs-settings-tab").children(texts.vscode.workspace)
                ),
              h.div.class("vs-settings-split").children(
                h.div
                  .class("vs-settings-toc")
                  .children(
                    h.p(Codicon(h, "chevron-down"), `${texts.vscode.extensions} (1)`),
                    h.p.class("vs-settings-toc-item").children("Swarm Review (1)")
                  ),
                h.div.class("vs-setting").children(
                  h.label
                    .attr("for", "vs-author")
                    .children(h.span.class("vs-setting-category").children("Swarm Review: "), h.strong(texts.vscode.authorSetting)),
                  h.p.class("vs-setting-description").attr("id", "vs-author-description").children(texts.vscode.authorDescription),
                  h.input
                    .ref(AuthorBox)
                    .class("vs-setting-input")
                    .attrs({ id: "vs-author", type: "text", autocomplete: "name", "aria-describedby": "vs-author-description" })
                    .value(loaded.author)
                    .on("input", ({ value }) => ViewerMessage.UpdatedAuthor({ name: value }))
                )
              )
            )
          )
      )
    : null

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

export const Overlays = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => [
  Menu(h, texts, loaded),
  QuickInput(h, texts, run, loaded),
  Settings(h, texts, loaded),
  Dialog(h, texts, loaded),
  Toasts(h, texts, loaded)
]
