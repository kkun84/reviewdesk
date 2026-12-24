import { basename } from "node:path"
import { expect, type FrameLocator, type Locator, type Page } from "@playwright/test"
import { Schema } from "effect"

const MENU_CLICK_DELAY_MS = 300

type CommandWithoutButton = "Comments: Focus on Comments View" | "Developer: Reload Window" | "View: Reopen Editor With..."

type RunMenuLabel = "Copy Review Result" | "Delete Review" | "Import Replies from Clipboard"

const EDITOR_TABS_AND_EXPLORER_ROWS = ".tabs-container [role=tab], .explorer-folders-view [role=treeitem]"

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

const openRunMenu = async (window: Page, run: Locator): Promise<Locator> => {
  await run.click({ button: "right" })

  return window.getByRole("menu").getByRole("menuitem")
}

export const chooseFromRunMenu = async (window: Page, run: Locator, label: RunMenuLabel): Promise<void> => {
  const items = await openRunMenu(window, run)
  await items.filter({ hasText: label }).click({ delay: MENU_CLICK_DELAY_MS })
}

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

  private async runCommandWithoutButton(command: CommandWithoutButton): Promise<void> {
    await this.fillQuickInput("F1", `>${command}`)
    await this.window.locator(".quick-input-list").getByText(command, { exact: true }).click()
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

  cursorLine(line: number): Locator {
    return this.window.locator(".statusbar").getByText(`Ln ${line}, Col 1`, { exact: true })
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
    const reloaded = this.window.waitForEvent("domcontentloaded")
    await this.runCommandWithoutButton("Developer: Reload Window")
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

  notification(text: string | RegExp): Locator {
    return this.window.locator(".notifications-toasts").getByText(text)
  }

  async runMenuLabels(run: Locator): Promise<ReadonlyArray<string>> {
    const items = await openRunMenu(this.window, run)
    await expect(items.first()).toBeVisible()
    const labels = await items.allInnerTexts()
    await this.window.keyboard.press("Escape")
    await expect(items).toHaveCount(0)

    return labels.map((label) => label.trim())
  }

  private get dialog(): Locator {
    return this.window.locator(".monaco-dialog-box")
  }

  private async answerDialog(button: string): Promise<void> {
    await this.dialog.getByRole("button", { name: button }).click()
    await expect(this.dialog).toHaveCount(0)
  }

  private async askToDelete(run: Locator): Promise<void> {
    await chooseFromRunMenu(this.window, run, "Delete Review")
    await expect(this.dialog).toContainText("Delete the review")
  }

  async cancelDeletingReview(run: Locator): Promise<void> {
    await this.askToDelete(run)
    await this.answerDialog("Cancel")
  }

  async deleteReview(run: Locator): Promise<void> {
    await this.askToDelete(run)
    await this.answerDialog("Move to Trash")

    const permanent = this.dialog.getByRole("button", { name: "Delete Permanently" })
    await expect.poll(async () => (await permanent.isVisible()) || (await run.count()) === 0).toBe(true)

    if (await permanent.isVisible()) {
      await this.answerDialog("Delete Permanently")
    }
  }

  async reopenActiveEditorWith(editor: string): Promise<void> {
    await this.runCommandWithoutButton("View: Reopen Editor With...")
    await this.window.locator(".quick-input-list").getByText(editor, { exact: true }).click()
  }

  async commentsPanelItem(text: string | RegExp): Promise<Locator> {
    await this.runCommandWithoutButton("Comments: Focus on Comments View")

    return this.window.locator(".part.panel").getByRole("treeitem").filter({ hasText: text })
  }

  setting(title: string): Locator {
    return this.window.locator(".settings-editor").getByText(title, { exact: true })
  }

  get diffEditor(): Locator {
    return this.window.locator(".monaco-diff-editor").first()
  }
}
