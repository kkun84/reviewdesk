import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { setTimeout as delay } from "node:timers/promises"
import { dirname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test"

const CLOSE_TIMEOUT_MS = 10_000

const closeWithin = async (app: ElectronApplication, timeout: number): Promise<boolean> => {
  const closed = app.close().then(
    () => true,
    () => false
  )

  if (await Promise.race([closed, delay(timeout, false)])) {
    return true
  }

  app.process().kill("SIGKILL")
  await closed

  return false
}

const OUTPUT_TAIL_CHARS = 8000

const recordOutput = (app: ElectronApplication): (() => string) => {
  let output = ""

  const append = (chunk: Buffer | string): void => {
    output = `${output}${String(chunk)}`.slice(-OUTPUT_TAIL_CHARS)
  }

  app.process().stdout?.on("data", append)
  app.process().stderr?.on("data", append)

  return () => output
}

type SettingValue = string | number | boolean | null | ReadonlyArray<SettingValue> | { readonly [key: string]: SettingValue }

export interface Workspace {
  readonly settings: Readonly<Record<string, SettingValue>>
  readonly files: Readonly<Record<string, string>>
}

interface LaunchOptions extends Workspace {
  readonly openFolder: boolean
  readonly codeCache: string
}

export interface Editor {
  readonly app: ElectronApplication
  readonly window: Page
  readonly workspace: string
  readonly userSettings: string
  readonly close: () => Promise<void>
}

export interface SharedEditor {
  readonly open: (workspace: Workspace) => Promise<Editor>
  readonly close: () => Promise<void>
}

interface OpenFolderAction {
  readonly id: "_files.windowOpen"
  readonly from: "menu"
  readonly args: readonly [
    toOpen: ReadonlyArray<{ readonly folderUri: { readonly $mid: 1; readonly scheme: "file"; readonly path: string } }>,
    options: { readonly forceReuseWindow: true }
  ]
}

interface ElectronWindow {
  readonly webContents: { readonly send: (channel: "vscode:runAction", action: OpenFolderAction) => void }
}

interface ElectronWindows {
  readonly BrowserWindow: { readonly getAllWindows: () => ReadonlyArray<ElectronWindow> }
}

const repository = resolve(import.meta.dirname, "..")

const executable = (): string => {
  const path = process.env["VSCODE_EXECUTABLE"]

  if (path === undefined) {
    throw new Error("VSCODE_EXECUTABLE is not set. Run the E2E tests with playwright.config.ts, whose globalSetup sets it.")
  }

  return path
}

export const writeFiles = async (root: string, files: Readonly<Record<string, string>>): Promise<void> => {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true })
    await writeFile(join(root, path), content)
  }
}

export const removeFolder = (path: string): Promise<void> => rm(path, { recursive: true, maxRetries: 10 })

const settingsText = (settings: Workspace["settings"]): string =>
  JSON.stringify({
    "workbench.startupEditor": "none",
    "workbench.secondarySideBar.defaultVisibility": "hidden",
    "workbench.tips.enabled": false,
    "telemetry.telemetryLevel": "off",
    "update.mode": "none",
    "extensions.autoUpdate": false,
    ...settings
  })

const writeWorkspace = (workspace: string, files: Workspace["files"]): Promise<void> => writeFiles(workspace, { ".keep": "", ...files })

export const launch = async (options: LaunchOptions): Promise<Editor> => {
  const profile = await mkdtemp(join(tmpdir(), "e2e-"))
  const workspace = join(profile, "w")
  const userSettings = join(profile, "u/User/settings.json")
  await writeFiles(profile, { "u/User/settings.json": settingsText(options.settings) })
  await symlink(options.codeCache, join(profile, "u/CachedData"), "junction")
  await writeWorkspace(workspace, options.files)

  const env: Record<string, string> = {}

  for (const [key, value] of Object.entries(process.env)) {
    if (key !== "ELECTRON_RUN_AS_NODE" && value !== undefined) {
      env[key] = value
    }
  }

  const app = await electron.launch({
    executablePath: executable(),
    env,
    args: [
      ...(options.openFolder ? [workspace] : []),
      `--extensionDevelopmentPath=${repository}`,
      `--user-data-dir=${join(profile, "u")}`,
      `--extensions-dir=${join(profile, "x")}`,
      "--disable-extensions",
      "--disable-workspace-trust",
      "--skip-welcome",
      "--skip-release-notes",
      "--disable-gpu",
      "--no-sandbox",
      "--password-store=basic",
      "--locale=en"
    ]
  })

  const output = recordOutput(app)

  return {
    app,
    window: await app.firstWindow(),
    workspace,
    userSettings,
    close: async () => {
      if (!(await closeWithin(app, CLOSE_TIMEOUT_MS))) {
        process.stderr.write(
          `エディタが${CLOSE_TIMEOUT_MS}ミリ秒で閉じなかったので、プロセスを終了しました。エディタの出力の末尾:\n${output()}\n`
        )
      }

      await removeFolder(profile)
    }
  }
}

const openInSameWindow = async ({ app, window }: Editor, workspace: string): Promise<void> => {
  await window.locator(".monaco-workbench").waitFor()
  const loaded = window.waitForEvent("domcontentloaded")
  await app.evaluate(
    ({ BrowserWindow }: ElectronWindows, path: string) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send("vscode:runAction", {
        id: "_files.windowOpen",
        from: "menu",
        args: [[{ folderUri: { $mid: 1, scheme: "file", path } }], { forceReuseWindow: true }]
      })
    },
    decodeURIComponent(pathToFileURL(workspace).pathname)
  )
  await loaded
}

const SETTINGS_KEPT_BETWEEN_WORKSPACES = {
  "comments.thread.experimental.style": "floating",
  "files.hotExit": "onExitAndWindowClose"
}

export const shareEditor = (codeCache: string): SharedEditor => {
  let shared: Editor | undefined
  let opened = 0

  return {
    open: async ({ files, settings }) => {
      const kept = { ...SETTINGS_KEPT_BETWEEN_WORKSPACES, ...settings }
      opened += 1

      if (shared === undefined) {
        shared = await launch({ files, settings: kept, openFolder: true, codeCache })

        return shared
      }

      const workspace = join(dirname(shared.workspace), String(opened), "w")
      await writeWorkspace(workspace, files)
      await writeFile(shared.userSettings, settingsText(kept))
      await openInSameWindow(shared, workspace)

      return { ...shared, workspace }
    },
    close: async () => {
      await shared?.close()
    }
  }
}
