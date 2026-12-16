import { runOverview } from "../../../../core/run-overview.ts"
import { ActionLabel } from "./action-label.ts"
import { chooseSkin } from "../header.ts"
import {
  filesWithFindings,
  subjectLabel,
  Title,
  ViewerMessage,
  type H,
  type Loaded,
  type Message,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { SkinSwitcher } from "../skin.ts"
import { Codicon } from "./icon.ts"
import { languageOf } from "./syntax.ts"
import { activeTab, type MenuKind } from "./state.ts"

const menuAt =
  (kind: MenuKind) =>
  (x: number, y: number): Message =>
    ViewerMessage.OpenedVscodeMenu({ kind, x, y })

const MENUBAR: ReadonlyArray<readonly [MenuKind, "file" | "edit" | "selection" | "view" | "go"]> = [
  ["file", "file"],
  ["edit", "edit"],
  ["selection", "selection"],
  ["view", "view"],
  ["go", "go"]
]

export const TitleBar = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const state = loaded.vscode

  return h.header.class("vs-titlebar").children(
    h.div.class("vs-titlebar-left").children(
      h.span.class("vs-window-appicon").children(Codicon(h, "checklist")),
      h.div
        .class("vs-menubar")
        .attrs({ role: "menubar", "aria-label": texts.vscode.menubarLabel })
        .children(
          MENUBAR.map(([kind, label]) =>
            h.button
              .key(kind)
              .class("vs-menubar-button", state.menu?.kind === kind && "open")
              .attrs({
                type: "button",
                role: "menuitem",
                "aria-haspopup": "menu",
                "aria-expanded": state.menu?.kind === kind ? "true" : "false"
              })
              .on("click", ({ x, y }) => menuAt(kind)(x === 0 ? 40 : x - 8, y === 0 ? 30 : 30))
              .children(h.span.class("vs-menubar-title").children(texts.vscode.menubar[label]))
          )
        )
    ),
    h.div.class("vs-titlebar-center").children(
      ActionLabel(
        h,
        texts.vscode.back,
        "arrow-left",
        state.back.length === 0 ? undefined : ViewerMessage.NavigatedVscode({ direction: "back" })
      ),
      ActionLabel(
        h,
        texts.vscode.forward,
        "arrow-right",
        state.forward.length === 0 ? undefined : ViewerMessage.NavigatedVscode({ direction: "forward" })
      ),
      h.button
        .class("vs-command-center")
        .attrs({ type: "button", "aria-label": texts.vscode.goToFile })
        .on("click", ViewerMessage.OpenedVscodeQuick({ mode: "file" }))
        .children(Codicon(h, "search"), h.span.class("vs-command-center-label").children(subjectLabel(run)))
    ),
    h.div.class("vs-titlebar-right").children(
      h.div
        .class("vs-layout-controls")
        .attrs({ role: "toolbar", "aria-label": texts.vscode.layoutControls })
        .children(
          ActionLabel(
            h,
            texts.vscode.toggleSideBar,
            state.sidebar ? "layout-sidebar-left" : "layout-sidebar-left-off",
            ViewerMessage.ToggledVscodeSidebar(),
            state.sidebar
          ),
          ActionLabel(
            h,
            texts.vscode.togglePanel,
            state.panel ? "layout-panel" : "layout-panel-off",
            ViewerMessage.ToggledVscodePanel(),
            state.panel
          )
        ),
      SkinSwitcher(h, texts.skin, "vscode", chooseSkin)
    ),
    h.h1.ref(Title).class("sr").attrs({ tabindex: "-1" }).children(subjectLabel(run))
  )
}

export const ActivityBar = (h: H, texts: Texts, loaded: Loaded) =>
  h.nav
    .class("vs-activitybar")
    .attr("aria-label", texts.vscode.activityBar)
    .children(
      h.div.class("vs-activity-top").children(
        h.button
          .class("vs-activity-item", loaded.vscode.sidebar && "checked")
          .attrs({
            type: "button",
            "aria-pressed": loaded.vscode.sidebar ? "true" : "false",
            "aria-label": "Swarm Review",
            title: "Swarm Review"
          })
          .on("click", ViewerMessage.ToggledVscodeSidebar())
          .children(h.span.class("vs-active-indicator"), Codicon(h, "checklist"))
      ),
      h.div.class("vs-activity-bottom").children(
        h.button
          .class("vs-activity-item")
          .attrs({ type: "button", "aria-haspopup": "menu", "aria-label": texts.vscode.accounts, title: texts.vscode.accounts })
          .on("click", ({ x, y }) => menuAt("accounts")(x + 24, y - 40))
          .children(h.span.class("vs-active-indicator"), Codicon(h, "account")),
        h.button
          .class("vs-activity-item")
          .attrs({ type: "button", "aria-haspopup": "menu", "aria-label": texts.vscode.manage, title: texts.vscode.manage })
          .on("click", ({ x, y }) => menuAt("manage")(x + 24, y - 30))
          .children(h.span.class("vs-active-indicator"), Codicon(h, "settings-gear"))
      )
    )

const LANGUAGE_NAMES = new Map<string, string>(
  Object.entries({
    c: "C",
    cpp: "C++",
    typescript: "TypeScript",
    typescriptreact: "TypeScript JSX",
    javascript: "JavaScript",
    javascriptreact: "JavaScript JSX",
    java: "Java",
    csharp: "C#",
    go: "Go",
    rust: "Rust",
    python: "Python",
    shellscript: "Shell Script",
    ruby: "Ruby",
    markdown: "Markdown",
    json: "JSON",
    jsonc: "JSON with Comments",
    yaml: "YAML",
    toml: "TOML",
    html: "HTML",
    xml: "XML",
    css: "CSS",
    sql: "SQL",
    php: "PHP",
    plaintext: "Plain Text"
  })
)

const activePath = (run: ReviewRun, tab: string | null): string | undefined => {
  if (tab?.startsWith("file-") === true) return filesWithFindings(run)[Number(tab.slice("file-".length))]?.path

  return tab?.startsWith("criterion-") === true ? `${tab.slice("criterion-".length)}.md` : undefined
}

export const StatusBar = (h: H, texts: Texts, run: ReviewRun, loaded: Loaded) => {
  const levels = runOverview(run).levels
  const tab = activeTab(loaded.vscode)
  const path = activePath(run, tab)
  const cursor = tab === null ? undefined : (loaded.vscode.cursors[tab] ?? { line: 0, column: 0 })

  return h.footer.class("vs-statusbar").children(
    h.div.class("vs-status-left").children(
      h.span.class("vs-status-item vs-status-remote").children(Codicon(h, "remote")),
      h.span
        .class("vs-status-item")
        .attrs({ role: "img", "aria-label": texts.vscode.problems(levels) })
        .children(Codicon(h, "error"), String(levels.error), Codicon(h, "warning"), String(levels.warning))
    ),
    h.div.class("vs-status-right").children(
      path === undefined || cursor === undefined
        ? null
        : [
            h.span
              .key("position")
              .class("vs-status-item")
              .children(texts.vscode.lineColumn(cursor.line + 1, cursor.column + 1)),
            h.span.key("spaces").class("vs-status-item").children(texts.vscode.spaces),
            h.span.key("encoding").class("vs-status-item").children("UTF-8"),
            h.span
              .key("language")
              .class("vs-status-item")
              .children(LANGUAGE_NAMES.get(languageOf(path).id) ?? "Plain Text")
          ],
      h.span
        .class("vs-status-item")
        .attrs({ role: "img", "aria-label": texts.vscode.notifications })
        .children(Codicon(h, loaded.unsaved && !loaded.vscode.dismissed ? "bell-dot" : "bell"))
    )
  )
}
