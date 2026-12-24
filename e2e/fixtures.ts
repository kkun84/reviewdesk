import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test as base, type Fixtures, type TestType } from "@playwright/test"
import { systemClipboard, type Clipboard } from "./pages/clipboard.ts"
import { openViewerWindow, ViewerPage } from "./pages/viewer-page.ts"
import { Workbench } from "./pages/workbench.ts"
import { launch, removeFolder, type Editor, type SettingValue } from "./vscode.ts"

interface Options {
  readonly settings: Readonly<Record<string, SettingValue>>
  readonly files: Readonly<Record<string, string>>
  readonly openFolder: boolean
}

interface Launched {
  readonly editor: Editor
}

interface Shown {
  readonly workbench: Workbench
  readonly workspace: string
  readonly userSettings: string
  readonly viewer: ViewerPage
}

interface WithClipboard {
  readonly clipboard: Clipboard
}

interface WorkerFixtures {
  readonly codeCache: string
}

const launched = base.extend<Options & Launched, WorkerFixtures>({
  settings: [{}, { option: true }],
  files: [{}, { option: true }],
  openFolder: [true, { option: true }],
  codeCache: [
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), "e2e-cache-"))
      await use(folder)
      await removeFolder(folder)
    },
    { scope: "worker" }
  ],
  editor: async ({ settings, files, openFolder, codeCache }, use) => {
    const editor = await launch({ settings, files, openFolder, codeCache })
    await use(editor)
    await editor.close()
  }
})

const shown: Fixtures<Shown, object, Launched> = {
  workbench: async ({ editor }, use) => {
    await editor.window.locator(".monaco-workbench").waitFor()
    await use(new Workbench(editor.window))
  },
  workspace: async ({ editor }, use) => {
    await use(editor.workspace)
  },
  userSettings: async ({ editor }, use) => {
    await use(editor.userSettings)
  },
  viewer: async ({ editor }, use) => {
    const page = await openViewerWindow(editor.app)
    await use(new ViewerPage(page))
    await page.close()
  }
}

export const test: TestType<Options & Shown, WorkerFixtures> = launched.extend<Shown>(shown)

const testWithClipboard: TestType<Options & Shown & WithClipboard, WorkerFixtures> = launched.extend<Shown & WithClipboard>({
  ...shown,
  clipboard: async ({ editor }, use) => {
    await use(systemClipboard(editor.app, editor.window))
  }
})

export const describeWithClipboard = (declare: (test: typeof testWithClipboard) => void): void => {
  testWithClipboard.describe("システムのクリップボードを使う", { lock: "clipboard" }, () => {
    declare(testWithClipboard)
  })
}

export { expect } from "@playwright/test"
