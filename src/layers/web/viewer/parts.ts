import type { Html } from "effect/ui/html"
import { localTimeLabel, localTimeLabelToSecond } from "../../../core/local-time.ts"

export const Time = <M>(h: Html.H<M>, time: string) => h.time.attr("datetime", time).children(localTimeLabel(new Date(time)))

export const TimeToSecond = <M>(h: Html.H<M>, time: string) =>
  h.time.attr("datetime", time).children(localTimeLabelToSecond(new Date(time)))

export const Reason = <M>(h: Html.H<M>, reason: string) => h.span.attr("lang", "ja").children(reason)

export const done = <M>(h: Html.H<M>, shown: boolean, label: string) =>
  shown ? [" ", h.span.class("done").attrs({ role: "img", "aria-label": label }).children("✓")] : []
