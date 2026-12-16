import { localTimeLabel } from "../../../../core/local-time.ts"
import { pairView } from "../../../../core/run-view.ts"
import { filesWithFindings, ViewerMessage, type H, type Loaded, type ReviewRun, type Texts } from "../kit.ts"
import { Codicon, FileIcon } from "./icon.ts"
import { OVERVIEW_TAB } from "./state.ts"

export type TabInfo =
  | { readonly kind: "overview"; readonly title: string; readonly path: string; readonly crumbs: ReadonlyArray<string> }
  | {
      readonly kind: "file"
      readonly index: number
      readonly paired: boolean
      readonly title: string
      readonly path: string
      readonly crumbs: ReadonlyArray<string>
    }
  | {
      readonly kind: "criterion"
      readonly id: string
      readonly title: string
      readonly path: string
      readonly crumbs: ReadonlyArray<string>
    }

const FILE_PREFIX = "file-"

const CRITERION_PREFIX = "criterion-"

const fileInfo = (texts: Texts, run: ReviewRun, index: number): TabInfo | undefined => {
  const file = filesWithFindings(run)[index]

  if (file === undefined) return undefined

  const pair = file.pair === undefined || run.kind !== "diff" ? undefined : run.diff.pairs[file.pair]
  const section = run.kind === "paths" ? "files" : pair === undefined || pairView(run, pair).after.artifact !== null ? "after" : "before"
  const name = file.path.slice(file.path.lastIndexOf("/") + 1)

  return {
    kind: "file",
    index,
    paired: pair !== undefined,
    title: texts.vscode.tabTitle(name, localTimeLabel(new Date(run.startTime))),
    path: file.path,
    crumbs: [section, ...file.path.split("/")]
  }
}

export const tabInfo = (texts: Texts, run: ReviewRun, tab: string): TabInfo | undefined => {
  if (tab === OVERVIEW_TAB) return { kind: "overview", title: texts.vscode.overviewTab, path: "review.swarm-review.sarif", crumbs: [] }

  if (tab.startsWith(FILE_PREFIX)) return fileInfo(texts, run, Number(tab.slice(FILE_PREFIX.length)))

  const id = tab.slice(CRITERION_PREFIX.length)

  return tab.startsWith(CRITERION_PREFIX) && run.criteria.some((criterion) => criterion.id === id)
    ? {
        kind: "criterion",
        id,
        title: `${id.slice(id.lastIndexOf("/") + 1)}.md`,
        path: `${id}.md`,
        crumbs: ["criteria", ...`${id}.md`.split("/")]
      }
    : undefined
}

export const EditorTabs = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded, group: number) => {
  const state = loaded.vscode.groups[group]

  return h.div
    .class("tabs-container")
    .attrs({ role: "tablist", "aria-label": texts.vscode.openEditors })
    .children(
      (state?.tabs ?? []).flatMap((tab) => {
        const info = tabInfo(texts, run, tab)

        if (info === undefined) return []

        const active = state?.active === tab
        const preview = state?.preview === tab

        return [
          h.div
            .key(tab)
            .class("tab", active && "active", preview && "preview")
            .attrs({ role: "presentation" })
            .children(
              h.button
                .class("tab-label")
                .attrs({
                  type: "button",
                  role: "tab",
                  "aria-selected": active ? "true" : "false",
                  "aria-description":
                    [preview ? texts.vscode.preview : "", info.kind === "overview" ? "" : texts.vscode.readOnly]
                      .filter((part) => part !== "")
                      .join("、") || undefined,
                  tabindex: active ? "0" : "-1"
                })
                .on("click", ViewerMessage.SelectedVscodeTab({ group, tab }))
                .on("dblclick", ViewerMessage.PinnedVscodeTab({ group, tab }))
                .children(
                  FileIcon(h, info.path),
                  h.span.class("label-name").children(info.title),
                  info.kind === "overview" ? null : Codicon(h, "lock-small", "tab-readonly")
                ),
              h.button
                .class("vs-action-label tab-close")
                .attrs({ type: "button", "aria-label": `${info.title} ${texts.vscode.closeTab}`, title: texts.vscode.closeTab })
                .on("click", ViewerMessage.ClosedVscodeTab({ group, tab }))
                .children(Codicon(h, "close"))
            )
        ]
      })
    )
}

export const Breadcrumbs = (h: H, texts: Texts, info: TabInfo) =>
  info.crumbs.length === 0
    ? null
    : h.nav
        .class("monaco-breadcrumbs")
        .attr("aria-label", texts.vscode.breadcrumbs)
        .children(
          h.ol(
            info.crumbs.map((crumb, at) =>
              h.li
                .key(`crumb-${at}`)
                .class("monaco-breadcrumb-item")
                .children(
                  at === info.crumbs.length - 1 ? [FileIcon(h, info.path), h.span.attr("aria-current", "location").children(crumb)] : crumb,
                  at === info.crumbs.length - 1 ? null : Codicon(h, "chevron-right", "breadcrumb-separator")
                )
            )
          )
        )
