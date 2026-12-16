import { GithubPage } from "./github/page.ts"
import { TopBar } from "./header.ts"
import { Reason, type H } from "./kit.ts"
import { Panes } from "./panes.ts"
import { parseOnce } from "./parse-once.ts"
import type { Skin } from "./skin.ts"
import { Start } from "./start.ts"
import type { Texts } from "./texts.ts"
import { isEmpty, isLoaded, type Loaded, type Model } from "./viewer-model.ts"
import { Workbench } from "./vscode/workbench.ts"

const Review = (h: H, texts: Texts, skin: Skin, model: Loaded) => {
  const parsed = parseOnce(model.text)

  if (!parsed.ok) return h.p.attr("role", "alert").children(texts.invalid, Reason(h, parsed.reason))

  const views = {
    github: () => GithubPage(h, texts, parsed.run, model),
    vscode: () => Workbench(h, texts, parsed.run, model),
    swarm: () => h.div.class("shell").children(TopBar(h, texts, parsed.run, model, skin), Panes(h, texts, parsed.run, model))
  }

  return views[skin]()
}

export const ViewerView = (h: H, texts: Texts, skin: Skin, page: Model) =>
  h.div
    .class("app", `skin-${skin}`)
    .children(isLoaded(page) ? Review(h, texts, skin, page) : isEmpty(page) ? Start(h, texts, skin, page) : null)
