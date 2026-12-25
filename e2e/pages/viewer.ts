import { readFile } from "node:fs/promises"
import { resolve } from "node:path"
import { expect, type ElectronApplication, type Locator, type Page } from "@playwright/test"
import { Schema } from "effect"

const VIEWER = resolve(import.meta.dirname, "../../dist/reviewdesk-viewer.html")

interface ElectronWindows {
  readonly BrowserWindow: new () => { readonly loadURL: (url: string) => Promise<void> }
}

export const openViewerWindow = async (app: ElectronApplication): Promise<Page> => {
  const opened = app.waitForEvent("window")
  await app.evaluate(({ BrowserWindow }: ElectronWindows) => new BrowserWindow().loadURL("about:blank"))
  const page = await opened
  await page.setContent(await readFile(VIEWER, "utf8"))

  return page
}

const FILE_ROW_TEXTS = `(() => {
  const backgroundOf = (element) => {
    const { backgroundColor } = getComputedStyle(element)
    return backgroundColor === "rgba(0, 0, 0, 0)" ? backgroundOf(element.parentElement) : backgroundColor
  }
  const ownText = (element) => [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.data).join("").trim()
  return [...document.querySelectorAll("nav button, nav button *")]
    .filter((element) => ownText(element) !== "")
    .map((element) => ({ text: ownText(element), color: getComputedStyle(element).color, background: backgroundOf(element) }))
})()`

const decodeDrawnTexts = Schema.decodeUnknownSync(
  Schema.Array(Schema.Struct({ text: Schema.String, color: Schema.String, background: Schema.String }))
)

const channel = (value: string): number => {
  const level = Number(value) / 255

  return level <= 0.04045 ? level / 12.92 : ((level + 0.055) / 1.055) ** 2.4
}

const luminance = (color: string): number => {
  const [, red, green, blue] = /^rgb\((\d+), (\d+), (\d+)\)$/u.exec(color) ?? []

  if (red === undefined || green === undefined || blue === undefined) throw new Error(`透けた色か、読めない色です: ${color}`)

  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue)
}

const contrast = (color: string, background: string): number => {
  const [one, other] = [luminance(color), luminance(background)]

  return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05)
}

export class Viewer {
  private readonly page: Page

  constructor(page: Page) {
    this.page = page
  }

  async show(result: string): Promise<void> {
    await this.page.getByRole("textbox", { name: "Paste Review Result" }).fill(result)
    await this.page.getByRole("button", { name: "Show", exact: true }).click()
  }

  async enterAuthor(name: string): Promise<void> {
    await this.page.getByRole("textbox", { name: "Your name" }).fill(name)
  }

  async closeFinding(): Promise<void> {
    await this.page.getByRole("button", { name: "Close as Completed" }).click()
  }

  async selectFile(name: string): Promise<void> {
    const row = this.fileRow(name)
    await row.click()
    await expect(row).toHaveAttribute("aria-current", "true")
  }

  async pointAtFile(name: string): Promise<void> {
    const row = this.fileRow(name)
    await row.hover()
    await expect(row.and(this.page.locator(":hover"))).toBeVisible()
  }

  async useColorScheme(colorScheme: "light" | "dark"): Promise<void> {
    await this.page.emulateMedia({ colorScheme })
  }

  async fileRowContrasts(): Promise<ReadonlyArray<{ readonly text: string; readonly ratio: number }>> {
    const drawn = decodeDrawnTexts(await this.page.evaluate(FILE_ROW_TEXTS))

    return drawn.map(({ text, color, background }) => ({ text, ratio: contrast(color, background) }))
  }

  private fileRow(name: string): Locator {
    return this.page.getByRole("navigation", { name: "Files with findings" }).getByRole("button", { name })
  }
}
