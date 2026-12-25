import { basename } from "node:path"
import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test"
import { Schema } from "effect"

const MENU_CLICK_DELAY_MS = 300

const REOPEN_AFTER_MS = 5_000

const EDITOR_TABS_AND_EXPLORER_ROWS = ".tabs-container [role=tab], .explorer-folders-view [role=treeitem]"

const HAS_UNFOLDED_BACKGROUND = `[...document.querySelectorAll(".editor-group-container.active .monaco-editor .view-overlays .cdr")]
  .map((element) => getComputedStyle(element))
  .some((style) => style.backgroundColor === style.getPropertyValue("--vscode-diffEditor-unchangedCodeBackground"))`

const recordRemovedLabels = (selector: string): string => `(() => {
  const removed = []
  const labels = () => new Set([...document.querySelectorAll(${JSON.stringify(selector)})].map((element) => element.getAttribute("aria-label")))
  let last = labels()
  new MutationObserver(() => {
    const now = labels()
    for (const label of last) if (!now.has(label)) removed.push(label)
    last = now
  }).observe(document.body, { subtree: true, childList: true, attributes: true })
  globalThis.reviewdeskRemovedLabels = removed
})()`

const isLabels = Schema.is(Schema.Array(Schema.String))

export class Workbench {
  private readonly window: Page

  constructor(window: Page) {
    this.window = window
  }

  private async fillQuickInput(key: string, text: string): Promise<void> {
    await this.window.keyboard.press(key)
    const input = this.window.locator(".quick-input-widget input.input")
    await expect(input).toBeVisible()
    await input.fill(text)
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
    const icon = activityBar.getByRole("tab", { name: /^Reviewdesk/u })
    const overflow = activityBar.getByRole("tab", { name: "Additional Views" })
    await expect(icon.or(overflow).first()).toBeVisible()

    if (await icon.isVisible()) {
      await icon.click()
    } else {
      await overflow.click()
      await this.window.getByRole("menuitemcheckbox", { name: "Reviewdesk" }).click({ delay: MENU_CLICK_DELAY_MS })
    }

    const view = this.window.locator(".part.sidebar")
    await expect(view.getByRole("heading", { name: /Review History/u })).toBeVisible()

    return view
  }

  treeItem(container: Locator, name: string | RegExp): Locator {
    return container.getByRole("treeitem", { name })
  }

  explorerRow(name: RegExp): Locator {
    return this.window.locator(".explorer-folders-view").getByRole("treeitem", { name })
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
    await expect(this.editorTab(/\.reviewdesk\.sarif/u)).toBeVisible()

    return this.overviewFrame
  }

  async openWorkspaceFile(path: string): Promise<void> {
    const modifier = process.platform === "darwin" ? "Meta" : "Control"
    await this.fillQuickInput(`${modifier}+P`, path)
    await expect(this.window.locator(".quick-input-list .monaco-list-row").first()).toContainText(basename(path))
    await this.window.keyboard.press("Enter")
  }

  get overviewFrame(): FrameLocator {
    return this.window.frameLocator("iframe.webview.ready").frameLocator("#active-frame")
  }

  get activeEditorText(): Locator {
    return this.window.locator(".editor-group-container.active .monaco-editor .view-lines").first()
  }

  private async scroll(pixels: number): Promise<void> {
    await this.window
      .locator(".editor-group-container.active .monaco-editor")
      .first()
      .hover({ position: { x: 100, y: 30 } })
    await this.window.mouse.wheel(0, pixels)
  }

  scrollUp(): Promise<void> {
    return this.scroll(-40)
  }

  scrollDown(): Promise<void> {
    return this.scroll(40)
  }

  get stickyLine(): Locator {
    return this.window.locator(".editor-group-container.active .sticky-widget .sticky-line-content")
  }

  get collapsedFolds(): Locator {
    return this.window.locator(".editor-group-container.active .monaco-editor .codicon-folding-manual-collapsed")
  }

  async expectUnfoldedBackground(shown: boolean): Promise<void> {
    await expect.poll(() => this.window.evaluate<boolean>(HAS_UNFOLDED_BACKGROUND)).toBe(shown)
  }

  get selectedText(): Locator {
    return this.window.locator(".editor-group-container.active .monaco-editor .selected-text")
  }

  foldBand(firstLine: string): Locator {
    return this.activeEditorText.locator(".view-line").filter({ hasText: firstLine })
  }

  async expectFoldBand(firstLine: string, label: string): Promise<void> {
    const band = this.foldBand(firstLine)
    await expect(band.locator("[class*=ced-]").first()).toHaveCSS("content", new RegExp(label, "u"), { pseudo: "before" })
    await expect(band.locator(".inline-folded")).toHaveCount(1)
    await expect(band.locator(".inline-folded")).not.toBeInViewport()
  }

  get commentThreads(): Locator {
    return this.window.locator(".review-widget")
  }

  commentThread(text: string | RegExp): Locator {
    return this.window.locator(".review-widget").filter({ hasText: text })
  }

  get floatingCommentThreads(): Locator {
    return this.window.locator(".comment-thread-floating-widget")
  }

  async reloadWindow(): Promise<void> {
    await this.fillQuickInput("F1", ">Developer: Reload Window")
    const reloaded = this.window.waitForEvent("domcontentloaded")
    await this.window.locator(".quick-input-list").getByText("Developer: Reload Window", { exact: true }).click()
    await reloaded
    await this.window.locator(".monaco-workbench").waitFor()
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

  async rewriteReply(thread: Locator, text: string): Promise<void> {
    await thread.locator(".review-thread-reply-button").dispatchEvent("click")
    await this.window.keyboard.press("ControlOrMeta+A")
    await this.window.keyboard.type(text)
  }

  async recordRemovedTabsAndExplorerRows(): Promise<() => Promise<ReadonlyArray<string>>> {
    await this.window.evaluate(recordRemovedLabels(EDITOR_TABS_AND_EXPLORER_ROWS))

    return async () => {
      const removed: unknown = await this.window.evaluate("globalThis.reviewdeskRemovedLabels")

      return isLabels(removed) ? removed : [`unexpected: ${JSON.stringify(removed)}`]
    }
  }

  comment(thread: Locator, text: string | RegExp): Locator {
    return thread.locator(".review-comment").filter({ hasText: text })
  }

  posted(container: Locator, text: string): Locator {
    return container.locator(".comment-body").getByText(text)
  }

  draft(container: Locator, text: string): Locator {
    return container.locator(".view-lines").getByText(text)
  }

  editButton(comment: Locator): Locator {
    return comment.getByRole("button", { name: "Edit", exact: true, includeHidden: true })
  }

  async rewriteComment(comment: Locator, text: string): Promise<void> {
    await this.editButton(comment).dispatchEvent("click")
    await expect(comment.locator(".edit-textarea .monaco-editor.focused")).toBeVisible()
    await this.window.keyboard.press("ControlOrMeta+A")
    await this.window.keyboard.press("Delete")
    await this.window.keyboard.type(text)
  }

  notification(text: string | RegExp): Locator {
    return this.window.locator(".notifications-toasts").getByText(text)
  }

  notificationButton(name: string): Locator {
    return this.window.locator(".notifications-toasts").getByRole("button", { name, exact: true })
  }

  async openContextMenu(item: Locator): Promise<Locator> {
    await item.click({ button: "right" })

    return this.window.getByRole("menu")
  }

  async closeContextMenu(): Promise<void> {
    await this.window.keyboard.press("Escape")
    await expect(this.window.getByRole("menu")).toHaveCount(0)
  }

  async contextMenu(item: Locator, label: string): Promise<void> {
    await expect(async () => {
      if ((await this.window.getByRole("menu").count()) > 0) {
        await this.closeContextMenu()
      }

      const menu = await this.openContextMenu(item)
      await menu.getByRole("menuitem", { name: label }).click({ delay: MENU_CLICK_DELAY_MS, timeout: REOPEN_AFTER_MS })
    }).toPass()
  }

  async rowAction(row: Locator, name: string): Promise<void> {
    await expect(async () => {
      await row.hover()
      await row.getByRole("button", { name }).click({ timeout: REOPEN_AFTER_MS })
    }).toPass()
  }

  get output(): Locator {
    return this.window.locator(".part.panel .output-view")
  }

  get dialog(): Locator {
    return this.window.locator(".monaco-dialog-box")
  }

  async answerDialog(button: string): Promise<void> {
    await this.dialog.getByRole("button", { name: button }).click()
    await expect(this.dialog).toHaveCount(0)
  }

  async deleteReview(run: Locator): Promise<void> {
    await this.contextMenu(run, "Delete Review")
    await expect(this.dialog).toContainText("Delete the review")
    await this.answerDialog("Move to Trash")

    const permanent = this.dialog.getByRole("button", { name: "Delete Permanently" })
    await expect.poll(async () => (await permanent.isVisible()) || (await run.count()) === 0).toBe(true)

    if (await permanent.isVisible()) {
      await this.answerDialog("Delete Permanently")
    }
  }

  async reopenActiveEditorWith(editor: string): Promise<void> {
    await this.fillQuickInput("F1", ">View: Reopen Editor With...")
    const list = this.window.locator(".quick-input-list")
    await list.getByText("View: Reopen Editor With...", { exact: true }).click()
    await list.getByText(editor, { exact: true }).click()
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
