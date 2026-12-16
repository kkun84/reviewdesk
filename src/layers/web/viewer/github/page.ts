import { openCount } from "../../../../core/replies.ts"
import { runOverview } from "../../../../core/run-overview.ts"
import { Actions, AuthorField, chooseSkin, Notices } from "../header.ts"
import {
  filesWithFindings,
  GithubTabButton,
  Icon,
  subjectLabel,
  Time,
  Title,
  ViewerMessage,
  type H,
  type Loaded,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { SkinSwitcher } from "../skin.ts"
import { ChecksTab, ConversationTab } from "./conversation.ts"
import { FilesTab } from "./files.ts"
import { GITHUB_TABS, type GithubTab } from "./state.ts"

const TAB_KEYS: ReadonlySet<string> = new Set(["ArrowLeft", "ArrowRight", "Home", "End"])

const tabCount = (run: ReviewRun, tab: GithubTab): number =>
  ({ conversation: run.findings.length, checks: run.criteria.length, files: filesWithFindings(run).length })[tab]

const Tabs = (h: H, texts: Texts, run: ReviewRun, current: GithubTab) =>
  h.div
    .class("gh-tabs")
    .attrs({ role: "tablist", "aria-label": texts.github.tabList })
    .children(
      GITHUB_TABS.map((tab) =>
        h.button
          .key(tab)
          .ref(GithubTabButton.at(tab))
          .class("gh-tab", tab === current && "selected")
          .attrs({
            type: "button",
            role: "tab",
            id: `gh-tab-${tab}`,
            "aria-selected": tab === current ? "true" : "false",
            "aria-controls": "gh-tab-panel",
            tabindex: tab === current ? "0" : "-1"
          })
          .on("click", ViewerMessage.SwitchedGithubTab({ tab }))
          .on("keydown", ({ key }) => (TAB_KEYS.has(key) ? ViewerMessage.PressedGithubTabKey({ key }) : undefined), {
            preventDefault: true
          })
          .children(
            Icon(h, ({ conversation: "comment", checks: "check", files: "file" } as const)[tab]),
            texts.github.tabs[tab],
            h.span.class("gh-counter").children(String(tabCount(run, tab)))
          )
      )
    )

const Badge = (h: H, texts: Texts, run: ReviewRun) => {
  const open = openCount(run) > 0

  return h.span
    .class("gh-state", open ? "gh-state-open" : "gh-state-done")
    .children(Icon(h, open ? "pullRequest" : "check"), open ? texts.github.badge.open : texts.github.badge.done)
}

const TitleArea = (h: H, texts: Texts, run: ReviewRun, model: Loaded) => {
  const overview = runOverview(run)

  return h.div
    .class("gh-title-area")
    .children(
      h.div
        .class("gh-title-row")
        .children(h.h1.ref(Title).class("gh-title").attrs({ tabindex: "-1" }).children(subjectLabel(run)), Actions(h, texts, model)),
      h.div
        .class("gh-meta")
        .children(
          Badge(h, texts, run),
          h.span
            .class("gh-meta-text")
            .children(
              h.strong(texts.github.meta(run.tool.name, overview.findings, overview.files.length)),
              " · ",
              texts.kind[overview.kind],
              " · ",
              texts.started,
              " ",
              Time(h, overview.startTime)
            )
        ),
      overview.successful ? null : h.p.class("notice").children(texts.stopped),
      Notices(h, texts, model)
    )
}

const Panel = (h: H, texts: Texts, run: ReviewRun, model: Loaded) => {
  const panels = {
    conversation: () => ConversationTab(h, texts, run, model),
    checks: () => ChecksTab(h, texts, run),
    files: () => FilesTab(h, texts, run, model)
  }

  return panels[model.github.tab]()
}

export const GithubPage = (h: H, texts: Texts, run: ReviewRun, model: Loaded) =>
  h.div.class("gh-page").children(
    h.header
      .class("gh-header")
      .children(
        h.span.class("gh-logo").children(Icon(h, "logo"), h.span.class("gh-app").children(run.tool.name)),
        h.span.class("gh-crumb").children(subjectLabel(run)),
        h.div.class("gh-header-tools").children(AuthorField(h, texts, model), SkinSwitcher(h, texts.skin, "github", chooseSkin))
      ),
    h.main.class("gh-main").children(
      TitleArea(h, texts, run, model),
      Tabs(h, texts, run, model.github.tab),
      h.div
        .class("gh-tab-panel")
        .attrs({ id: "gh-tab-panel", role: "tabpanel", "aria-labelledby": `gh-tab-${model.github.tab}` })
        .children(Panel(h, texts, run, model))
    )
  )
