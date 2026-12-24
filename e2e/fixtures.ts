import { test as base } from "@playwright/test"
import { Workbench } from "./pages/workbench.ts"
import { startHost, type Editor, type SettingValue } from "./vscode.ts"

interface Options {
  readonly settings: Readonly<Record<string, SettingValue>>
  readonly files: Readonly<Record<string, string>>
  readonly openFolder: boolean
}

interface Fixtures {
  readonly editor: Editor
  readonly workbench: Workbench
  readonly workspace: string
}

type Host = Awaited<ReturnType<typeof startHost>>

interface WorkerFixtures {
  readonly host: Host
}

const HOST_TIMEOUT_MS = 180_000

export const test = base.extend<Options & Fixtures, WorkerFixtures>({
  settings: [{}, { option: true }],
  files: [{}, { option: true }],
  openFolder: [true, { option: true }],
  host: [
    async ({}, use) => {
      const host = await startHost()
      await use(host)
      await host.close()
    },
    { scope: "worker", timeout: HOST_TIMEOUT_MS }
  ],
  editor: async ({ settings, files, openFolder, host }, use) => {
    if (openFolder) {
      await use(await host.openWorkspace({ settings, files }))

      return
    }

    const own = await startHost(settings)
    await use(own.editor)
    await own.close()
  },
  workbench: async ({ editor }, use) => {
    await editor.window.locator(".monaco-workbench").waitFor()
    await use(new Workbench(editor.window))
  },
  workspace: async ({ editor }, use) => {
    await use(editor.workspace)
  }
})

export { expect } from "@playwright/test"
