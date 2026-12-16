import { Icon, type DiffStatus, type H, type IconName, type Texts } from "../kit.ts"

const STATUS_ICONS: Readonly<Record<DiffStatus, IconName>> = {
  added: "added",
  deleted: "deleted",
  modified: "modified",
  renamed: "renamed",
  copied: "added"
}

export const StatusIcon = (h: H, texts: Texts, status: DiffStatus | undefined) =>
  status === undefined
    ? null
    : h.span
        .class(`gh-status gh-status-${status}`)
        .attrs({ role: "img", "aria-label": texts.github.status[status] })
        .children(Icon(h, STATUS_ICONS[status]))
