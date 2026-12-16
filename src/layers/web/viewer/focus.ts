import { Component, type Renderer } from "effect/ui"
import { HtmlCommand } from "effect/ui/html"

export const focus = <N extends HTMLElement>(ref: Renderer.Ref<N>) => HtmlCommand.focus(ref, () => Component.noop)

export const reveal = <N extends HTMLElement>(ref: Renderer.Ref<N>) =>
  HtmlCommand.scrollIntoView(ref, () => Component.noop, { block: "start" })
