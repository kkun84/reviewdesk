import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import type { ElectronApplication, Locator, Page } from "@playwright/test"

const VIEWER = resolve(import.meta.dirname, "../../dist/reviewdesk-viewer.html")

const NARROW = { width: 360, height: 640 }

interface ElectronWindows {
  readonly BrowserWindow: new (options: typeof NARROW) => { readonly loadURL: (url: string) => Promise<void> }
}

export const openViewerWindow = async (app: ElectronApplication): Promise<Page> => {
  const opened = app.waitForEvent("window")
  await app.evaluate(({ BrowserWindow }: ElectronWindows, size) => new BrowserWindow(size).loadURL("about:blank"), NARROW)
  const page = await opened
  await page.setContent(await readFile(VIEWER, "utf8"))

  return page
}

export class ViewerPage {
  private readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  async chooseFile(label: string, name: string, text: string): Promise<void> {
    await this.page.getByLabel(label).setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) })
  }

  async writeReply(text: string): Promise<void> {
    await this.page.getByRole("textbox", { name: "Reply" }).fill(text)
  }

  notice(role: "alert" | "status", text: string): Locator {
    return this.page.getByRole(role).filter({ hasText: text })
  }

  hiddenWidth(): Promise<number> {
    return this.page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
  }
}
