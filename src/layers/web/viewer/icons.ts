import type { Html } from "effect/ui/html"

const PATHS = {
  chevronRight: "M6 3.5 10.5 8 6 12.5",
  chevronDown: "M3.5 6 8 10.5 12.5 6",
  close: "M4 4l8 8M12 4l-8 8",
  file: "M3.5 1.5h6l3 3v10h-9zM9.5 1.5v3h3",
  folder: "M1.5 3h4.5l1.5 1.5h7v9h-13z",
  comment: "M2 2.5h12v8.5H7.5L4.5 14v-3H2z",
  check: "M3 8.5l3 3 7-7",
  added: "M2.5 2.5h11v11h-11zM8 5v6M5 8h6",
  modified: "M2.5 2.5h11v11h-11zM7 8a1 1 0 1 0 2 0 1 1 0 1 0-2 0",
  deleted: "M2.5 2.5h11v11h-11zM5 8h6",
  renamed: "M2.5 2.5h11v11h-11zM5 8h6M8.5 5.5 11 8l-2.5 2.5",
  foldUp: "M8 13V4M4.5 7.5 8 4l3.5 3.5M3 2h10",
  foldDown: "M8 3v9M4.5 8.5 8 12l3.5-3.5M3 14h10",
  unfold: "M8 1.5v4M5.5 3.5 8 1l2.5 2.5M8 14.5v-4M5.5 12.5 8 15l2.5-2.5M3 8h10",
  sideBar: "M1.5 2.5h13v11h-13zM6 2.5v11",
  panel: "M1.5 2.5h13v11h-13zM1.5 9.5h13",
  copy: "M5.5 5.5h8v8h-8zM2.5 10.5v-8h8",
  table: "M1.5 2.5h13v11h-13zM1.5 6h13M1.5 9.5h13M6 2.5v11",
  paste: "M4 2.5H2.5v12h11v-12H12M5.5 1.5h5v2.5h-5z",
  book: "M8 4C6.5 3 4 2.5 1.5 2.5v10c2.5 0 5 .5 6.5 1.5 1.5-1 4-1.5 6.5-1.5v-10C12 2.5 9.5 3 8 4zM8 4v10",
  reopen: "M3 8a5 5 0 1 0 1.5-3.5M2.5 2v3h3",
  account: "M8 8.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2.5 14.5c.5-3 2.5-4.5 5.5-4.5s5 1.5 5.5 4.5",
  checklist: "M2 3.5l1 1 2-2M7 3.5h7M2 8l1 1 2-2M7 8h7M2 12.5l1 1 2-2M7 12.5h7",
  warning: "M8 1.5 15 14H1zM8 6v4M8 11.5v1",
  error: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM5.5 5.5l5 5M10.5 5.5l-5 5",
  info: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM8 7v4.5M8 4.5v1",
  pullRequest:
    "M4 2.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM4 5.5v5M4 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zM12 10.5V5.5a2 2 0 0 0-2-2H7M8.5 2 7 3.5 8.5 5",
  inline: "M1.5 2.5h13v11h-13zM4 6h8M4 10h8",
  split: "M1.5 2.5h13v11h-13zM8 2.5v11",
  more: "M3 8h.01M8 8h.01M13 8h.01",
  logo: "M8 1 14.5 4.75v6.5L8 15 1.5 11.25v-6.5zM5 8l2 2 4-4"
} as const

export type IconName = keyof typeof PATHS

export const Icon = <M>(h: Html.H<M>, name: IconName) =>
  h.svg
    .class("icon", `icon-${name}`)
    .attrs({
      viewBox: "0 0 16 16",
      width: "16",
      height: "16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": name === "more" ? "2.5" : "1.25",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true"
    })
    .children(h.path.attr("d", PATHS[name]))
