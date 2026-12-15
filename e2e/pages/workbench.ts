import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test"

const MENU_CLICK_DELAY_MS = 300

export class Workbench {
  private readonly window: Page

  constructor(window: Page) {
    this.window = window
  }

  async type(text: string): Promise<void> {
    await this.window.keyboard.type(text)
  }

  editorTab(name: string | RegExp): Locator {
    return this.window.getByRole("tab", { name })
  }

  editorAction(name: string): Locator {
    return this.window.locator(".editor-group-container.active .editor-actions").getByRole("button", { name })
  }

  async openHistory(): Promise<Locator> {
    const activityBar = this.window.locator(".part.activitybar")
    const icon = activityBar.getByRole("tab", { name: /^Swarm Review/u })
    const overflow = activityBar.getByRole("tab", { name: "Additional Views" })
    await expect(icon.or(overflow).first()).toBeVisible()

    if (await icon.isVisible()) {
      await icon.click()
    } else {
      await overflow.click()
      await this.window.getByRole("menuitemcheckbox", { name: "Swarm Review" }).click({ delay: MENU_CLICK_DELAY_MS })
    }

    const view = this.window.locator(".part.sidebar")
    await expect(view.getByRole("heading", { name: /Review History/u })).toBeVisible()

    return view
  }

  treeItem(container: Locator, name: string | RegExp): Locator {
    return container.getByRole("treeitem", { name })
  }

  async expand(item: Locator): Promise<void> {
    await item.locator(".monaco-tl-twistie").click()
    await expect(item).toHaveAttribute("aria-expanded", "true")
  }

  async openRunFile(view: Locator, run: RegExp, file: RegExp): Promise<void> {
    await this.expand(this.treeItem(view, run))
    await this.treeItem(view, file).click()
  }

  async openSingleFinding(file: RegExp, message: string): Promise<{ readonly view: Locator; readonly thread: Locator }> {
    const view = await this.openHistory()
    await this.openRunFile(view, /1 needs action · src · 1 finding in 1 file/u, file)
    const thread = this.commentThread(message)
    await expect(thread).toBeVisible()

    return { view, thread }
  }

  async openRunOverview(view: Locator, run: RegExp): Promise<FrameLocator> {
    await this.treeItem(view, run).click()
    await expect(this.editorTab(/\.swarm-review\.sarif/u)).toBeVisible()

    return this.overviewFrame
  }

  async openOverviewLink(run: RegExp, link: string): Promise<void> {
    const view = await this.openHistory()
    const preview = await this.openRunOverview(view, run)
    await preview.getByRole("link", { name: link }).click()
  }

  async openWorkspaceFile(path: string): Promise<void> {
    const modifier = process.platform === "darwin" ? "Meta" : "Control"
    await this.window.keyboard.press(`${modifier}+P`)
    const input = this.window.locator(".quick-input-widget input.input")
    await expect(input).toBeVisible()
    await input.fill(path)
    await expect(this.window.locator(".quick-input-list .monaco-list-row").first()).toBeVisible()
    await this.window.keyboard.press("Enter")
  }

  get overviewFrame(): FrameLocator {
    return this.window.frameLocator("iframe.webview.ready").frameLocator("#active-frame")
  }

  get activeEditorText(): Locator {
    return this.window.locator(".editor-group-container.active .monaco-editor .view-lines").first()
  }

  get commentThreads(): Locator {
    return this.window.locator(".review-widget")
  }

  commentThread(text: string | RegExp): Locator {
    return this.window.locator(".review-widget").filter({ hasText: text })
  }

  async reply(thread: Locator, text: string): Promise<void> {
    const button = thread.locator(".review-thread-reply-button")

    if (await button.isVisible()) {
      await button.click()
    } else {
      await thread.locator(".comment-form .monaco-editor").click()
    }

    await this.window.keyboard.type(text)
  }

  notification(text: string | RegExp): Locator {
    return this.window.locator(".notifications-toasts").getByText(text)
  }

  async openContextMenu(item: Locator): Promise<Locator> {
    await item.click({ button: "right" })

    return this.window.getByRole("menu")
  }

  async contextMenu(item: Locator, label: string): Promise<void> {
    const menu = await this.openContextMenu(item)
    await menu.getByRole("menuitem", { name: label }).click({ delay: MENU_CLICK_DELAY_MS })
  }

  async commentsPanelItem(text: string | RegExp): Promise<Locator> {
    await this.window.keyboard.press("F1")
    await this.window.keyboard.type("Focus on Comments View")
    await this.window.keyboard.press("Enter")

    return this.window.locator(".part.panel").getByRole("treeitem").filter({ hasText: text })
  }

  setting(title: string): Locator {
    return this.window.locator(".settings-editor").getByText(title, { exact: true })
  }

  get diffEditor(): Locator {
    return this.window.locator(".monaco-diff-editor").first()
  }
}
