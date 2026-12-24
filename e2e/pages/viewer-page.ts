import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, type ElectronApplication, type Locator, type Page } from "@playwright/test"
import { Schema } from "effect"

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

const DRAWN_TEXTS = `(() => {
  const backgroundOf = (element) => {
    const { backgroundColor } = getComputedStyle(element)
    return backgroundColor === "rgba(0, 0, 0, 0)" && element.parentElement !== null ? backgroundOf(element.parentElement) : backgroundColor
  }
  const textOf = (element) =>
    element.matches("input, textarea")
      ? element.value
      : [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data).join("")
  return [...document.querySelectorAll("body *")]
    .filter((element) => textOf(element).trim() !== "" && element.checkVisibility() && !element.matches(":disabled"))
    .map((element) => ({ text: textOf(element).trim(), color: getComputedStyle(element).color, background: backgroundOf(element) }))
})()`

const decodeDrawnTexts = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ text: Schema.String, color: Schema.String, background: Schema.String }))
)

const MINIMUM_CONTRAST = 4.5

const luminance = (color: string): number => {
  const [red = Number.NaN, green = Number.NaN, blue = Number.NaN] = (/^rgb\((\d+), (\d+), (\d+)\)$/u.exec(color) ?? [])
    .slice(1)
    .map((channel) => {
      const value = Number(channel) / 255

      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
    })

  return 0.2126 * red + 0.7152 * green + 0.0722 * blue
}

const contrast = (one: string, other: string): number => {
  const [darker = Number.NaN, lighter = Number.NaN] = [luminance(one), luminance(other)].toSorted((a, b) => a - b)

  return (lighter + 0.05) / (darker + 0.05)
}

export class ViewerPage {
  private readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  async chooseFile(label: string, name: string, text: string): Promise<void> {
    await this.page.getByLabel(label).setInputFiles({ name, mimeType: "application/json", buffer: Buffer.from(text) })
  }

  async showCriteria(): Promise<void> {
    await this.page.getByText(/^Criteria \(/u).click()
  }

  async showFile(name: string): Promise<void> {
    await this.fileRows.filter({ hasText: name }).click()
    await expect(this.page.getByRole("heading", { level: 2, name })).toBeVisible()
  }

  async enterAuthor(name: string): Promise<void> {
    await this.page.getByRole("textbox", { name: "Your name" }).fill(name)
  }

  async writeReply(finding: string, text: string): Promise<void> {
    await this.finding(finding).getByRole("textbox", { name: "Reply" }).fill(text)
  }

  async close(finding: string, action: "Close as Completed" | "Close as Not Planned"): Promise<void> {
    await this.finding(finding).getByRole("button", { name: action }).click()
    await expect(this.finding(finding).getByRole("button", { name: "Reopen" })).toBeVisible()
  }

  notice(role: "alert" | "status", text: string): Locator {
    return this.page.getByRole(role).filter({ hasText: text })
  }

  hiddenWidth(): Promise<number> {
    return this.page.evaluate("document.documentElement.scrollWidth - document.documentElement.clientWidth")
  }

  async lowContrasts(): Promise<ReadonlyArray<string>> {
    const found = new Set<string>()

    for (const colorScheme of ["light", "dark"] as const) {
      await this.page.emulateMedia({ colorScheme })
      await this.page.waitForFunction(`matchMedia("(prefers-color-scheme: ${colorScheme})").matches`)

      for (const pointed of [this.page.locator("body"), ...(await this.fileRows.all())]) {
        await pointed.hover()

        for (const { text, color, background } of decodeDrawnTexts(await this.page.evaluate(DRAWN_TEXTS))) {
          const ratio = contrast(color, background)

          if (!(ratio >= MINIMUM_CONTRAST)) found.add(`${colorScheme}: ${background}の上の${color}の「${text}」は${ratio.toFixed(2)}`)
        }
      }
    }

    return [...found]
  }

  private get fileRows(): Locator {
    return this.page.getByRole("navigation", { name: "Files with findings" }).getByRole("button")
  }

  private finding(message: string): Locator {
    return this.page.getByRole("article").filter({ hasText: message })
  }
}
