import type { H, Message } from "../kit.ts"
import { Codicon, type CodiconName } from "./icon.ts"

const pressedOf = (pressed: boolean | undefined) => (pressed === undefined ? undefined : pressed ? "true" : "false")

export const ActionLabel = (h: H, label: string, icon: CodiconName, message: Message | undefined, pressed?: boolean) =>
  h.button
    .class("vs-action-label", pressed === true && "checked")
    .attrs({ type: "button", "aria-label": label, title: label, "aria-pressed": pressedOf(pressed) })
    .disabled(message === undefined)
    .on("click", () => message)
    .children(Codicon(h, icon))
