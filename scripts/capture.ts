import { readFile, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { chromium, type Page } from "@playwright/test"
import { launch } from "../e2e/vscode.ts"
import { Workbench } from "../e2e/pages/workbench.ts"

const directory = resolve(process.argv[2] ?? "out/evidence")
const sample = await readFile(join(directory, "sample.sarif"), "utf8")
const states = new Map<string, unknown>()

const capture = async (page: Page, key: string) => {
  await page.evaluate("document.fonts.ready")
  await page.mouse.move(1, 1)
  await page.evaluate("new Promise(resolve => setTimeout(resolve, 550))")
  const area = page.viewportSize()
  states.set(key, {
    area,
    focus: await page.evaluate("document.activeElement?.outerHTML.split('>')[0].slice(0,160)"),
    tree: await page.locator("body").ariaSnapshot()
  })
  await page.screenshot({ path: join(directory, key + ".png"), animations: "disabled", caret: "hide" })
}

const tabs = async (page: Page) => {
  for (const [i, item] of (await page.getByRole("tab").all()).entries()) {
    await item.click()
    await capture(page, "github-tab-" + i)
  }
}

const web = async () => {
  const browser = await chromium.launch({
    executablePath: process.argv[3] ?? "chromium",
    headless: false,
    args: ["--disable-gpu", "--window-size=1460,1020", "--window-position=0,0"]
  })

  try {
    for (const [width, height, locale, colorScheme] of [
      [1440, 900, "ja-JP", "light"],
      [1024, 768, "en-US", "dark"],
      [390, 844, "ja-JP", "light"]
    ] as const) {
      const page = await browser.newPage({ viewport: { width, height }, locale, colorScheme, timezoneId: "Asia/Tokyo" })
      await page.clock.setFixedTime(new Date("2026-12-16T00:00:00Z"))
      await page.goto(new URL("../dist/swarm-review-viewer.html", import.meta.url).href)
      await capture(page, "start-" + width)
      await page.locator("textarea").first().fill(sample)
      await page.locator("form button").first().click()
      await page.locator("form.paste").waitFor({ state: "hidden" })

      for (const skin of ["swarm", "github", "vscode"]) {
        const radio = page.locator('input[type=radio][value="' + skin + '"]')

        if ((await radio.count()) > 0) await radio.check({ force: true })
        else if (skin !== "swarm") continue
        await page.evaluate("new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))")
        await capture(page, skin + "-" + width)

        if (skin === "github" && width === 1440) await tabs(page)
      }

      await page.close()
    }
  } finally {
    await browser.close()
  }
}

const preview = async () => {
  const browser = await chromium.launch({ executablePath: process.argv[3] ?? "chromium" })

  try {
    const page = await browser.newPage()
    const html = await readFile(join(directory, "../reports/03-viewer-preview.html"), "utf8")
    await page.route("**/*", (route) => route.abort())
    await page.route("https://preview.test/viewer", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }))
    await page.setContent('<iframe sandbox="allow-scripts" width="1180" height="680" src="https://preview.test/viewer"></iframe>')
    const frame = page.frameLocator("iframe")
    await frame.getByText("Check total").first().waitFor({ timeout: 10000 })
    await frame.locator('input[value="github"]').check({ force: true, timeout: 10000 })
    await frame.getByRole("tab").first().waitFor({ timeout: 10000 })
  } finally {
    await browser.close()
  }
}

const extension = async () => {
  const editor = await launch({
    settings: {
      "comments.collapseOnResolve": false,
      "chat.disableAIFeatures": true,
      "workbench.colorTheme": "Default Dark Modern",
      "editor.cursorBlinking": "solid"
    },
    openFolder: true,
    files: { ".review-history/example.swarm-review.sarif": sample, "src/main.c": "int total = 1;\n" }
  })

  try {
    await editor.window.locator(".monaco-workbench").waitFor()
    await editor.window
      .getByRole("tab", { name: /^Swarm Review|Additional Views/u })
      .first()
      .waitFor()
    const work = new Workbench(editor.window)
    const view = await work.openHistory()
    const run = /needs? action/u
    await work.openRunOverview(view, run)
    await capture(editor.window, "extension-overview")
    await work.openRunFile(view, run, /main\.c/u)
    const thread = work.commentThread("Check total")
    await thread.waitFor()
    await capture(editor.window, "extension-thread")
    const removed = await work.recordRemovedTabsAndExplorerRows()
    await work.reply(thread, "Checked")
    await thread.getByRole("button", { name: "Close as Completed" }).click()
    await work.commentThread("Check total").getByText("Closed as completed", { exact: true }).waitFor()
    await work.commentThread("Check total").getByText("Checked", { exact: true }).first().waitFor()
    await capture(editor.window, "extension-reply")
    states.set("removed", await removed())
  } finally {
    await editor.close()
  }
}

try {
  if (process.argv[4] === "extension") await extension()
  else if (process.argv[4] === "preview") await preview()
  else await web()
} finally {
  await writeFile(join(directory, process.argv[4] + ".json"), JSON.stringify(Object.fromEntries(states), null, 2))
}
