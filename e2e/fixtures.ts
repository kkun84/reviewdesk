import { mkdtemp } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test as base } from "@playwright/test"
import { openViewerWindow, Viewer } from "./pages/viewer.ts"
import { Workbench } from "./pages/workbench.ts"
import { launch, removeFolder, shareEditor, type Editor, type SharedEditor, type Workspace } from "./vscode.ts"

interface Options extends Workspace {
  readonly start: "reopened" | "first launch" | "without folder"
}

interface Fixtures {
  readonly editor: Editor
  readonly workbench: Workbench
  readonly workspace: string
  readonly viewer: Viewer
}

interface WorkerFixtures {
  readonly codeCache: string
  readonly sharedEditor: SharedEditor
}

export const test = base.extend<Options & Fixtures, WorkerFixtures>({
  settings: [{}, { option: true }],
  files: [{}, { option: true }],
  start: ["reopened", { option: true }],
  codeCache: [
    async ({}, use) => {
      const folder = await mkdtemp(join(tmpdir(), "e2e-cache-"))
      await use(folder)
      await removeFolder(folder)
    },
    { scope: "worker" }
  ],
  sharedEditor: [
    async ({ codeCache }, use) => {
      const editor = shareEditor(codeCache)
      await use(editor)
      await editor.close()
    },
    { scope: "worker" }
  ],
  editor: async ({ settings, files, start, codeCache, sharedEditor }, use) => {
    if (start === "reopened") {
      await use(await sharedEditor.open({ settings, files }))

      return
    }

    const editor = await launch({ settings, files, openFolder: start === "first launch", codeCache })
    await use(editor)
    await editor.close()
  },
  workbench: async ({ editor }, use) => {
    await editor.window.locator(".monaco-workbench").waitFor()
    await use(new Workbench(editor.window))
  },
  workspace: async ({ editor }, use) => {
    await use(editor.workspace)
  },
  viewer: async ({ editor }, use) => {
    const page = await openViewerWindow(editor.app)
    await use(new Viewer(page))
    await page.close()
  }
})

export { expect } from "@playwright/test"
