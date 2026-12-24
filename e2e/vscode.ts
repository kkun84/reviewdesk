import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { setTimeout as delay } from "node:timers/promises"
import { dirname, join, resolve } from "node:path"
import { _electron as electron, type ElectronApplication, type Page } from "@playwright/test"

const CLOSE_TIMEOUT_MS = 10_000

const ACTION_TIMEOUT_MS = 45_000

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

export type SettingValue = string | number | boolean | null | ReadonlyArray<SettingValue> | { readonly [key: string]: SettingValue }

type Settings = Readonly<Record<string, SettingValue>>

interface WorkspaceOptions {
  readonly settings: Settings
  readonly files: Readonly<Record<string, string>>
}

export interface Editor {
  readonly app: ElectronApplication
  readonly window: Page
  readonly workspace: string
  readonly userSettings: string
}

interface Host {
  readonly editor: Editor
  readonly openWorkspace: (options: WorkspaceOptions) => Promise<Editor>
  readonly close: () => Promise<void>
}

const MAX_WORKSPACES = 100

const BASE_SETTINGS = {
  "workbench.startupEditor": "none",
  "workbench.secondarySideBar.defaultVisibility": "hidden",
  "workbench.tips.enabled": false,
  "window.dialogStyle": "custom",
  "files.hotExit": "onExitAndWindowClose",
  "chat.disableAIFeatures": true,
  "editor.minimap.enabled": false,
  "workbench.reduceMotion": "on",
  "git.enabled": false,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "extensions.autoUpdate": false
} satisfies Settings

const settingsJson = (settings: Settings): string => JSON.stringify({ ...BASE_SETTINGS, ...settings })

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

const editorEnv = () =>
  Object.fromEntries(
    Object.entries(process.env).flatMap(([key, value]) =>
      key === "ELECTRON_RUN_AS_NODE" || value === undefined ? [] : [[key, value] as const]
    )
  )

const reuseWindow = async (args: ReadonlyArray<string>): Promise<void> => {
  const child = spawn(executable(), ["--reuse-window", ...args], { env: editorEnv(), stdio: "ignore" })
  await once(child, "close")

  if (child.exitCode !== 0) throw new Error(`開き直すコマンドが終了コード${String(child.exitCode)}で終わりました`)
}

export const startHost = async (settings: Settings = {}): Promise<Host> => {
  const root = await mkdtemp(join(tmpdir(), "e2e-"))
  const userSettings = join(root, "u/User/settings.json")
  const profiles = Array.from({ length: MAX_WORKSPACES }, (_, index) => `p${index}`)
  const unused = profiles.values()

  await writeFiles(root, {
    "u/User/settings.json": settingsJson(settings),
    "u/User/globalStorage/storage.json": JSON.stringify({ userDataProfiles: profiles.map((name) => ({ name, location: name })) })
  })

  const args = [
    `--user-data-dir=${join(root, "u")}`,
    `--extensions-dir=${join(root, "x")}`,
    "--disable-extensions",
    "--disable-workspace-trust",
    "--skip-welcome",
    "--skip-release-notes",
    "--disable-gpu",
    "--no-sandbox",
    "--password-store=basic",
    "--locale=en"
  ]

  const app = await electron.launch({
    executablePath: executable(),
    env: editorEnv(),
    args: [`--extensionDevelopmentPath=${repository}`, ...args]
  })

  app.context().setDefaultTimeout(ACTION_TIMEOUT_MS)
  const output = recordOutput(app)
  const window = await app.firstWindow()
  await window.locator(".monaco-workbench").waitFor()

  return {
    editor: { app, window, workspace: root, userSettings },
    openWorkspace: async (options) => {
      const { value: profile } = unused.next()

      if (profile === undefined) throw new Error(`1つのエディタで開けるワークスペースは${MAX_WORKSPACES}個までです`)

      const workspace = join(root, profile)
      const profileSettings = join(root, `u/User/profiles/${profile}/settings.json`)
      await writeFiles(root, { [`u/User/profiles/${profile}/settings.json`]: settingsJson(options.settings) })
      await writeFiles(workspace, { ".keep": "", ...options.files })
      const opened = window.waitForEvent("domcontentloaded")
      await Promise.race([opened, reuseWindow([`--profile=${profile}`, workspace, ...args]).then(() => opened)])

      return { app, window, workspace, userSettings: profileSettings }
    },
    close: async () => {
      if (!(await closeWithin(app, CLOSE_TIMEOUT_MS))) {
        process.stderr.write(
          `エディタが${CLOSE_TIMEOUT_MS}ミリ秒で閉じなかったので、プロセスを終了しました。エディタの出力の末尾:\n${output()}\n`
        )
      }

      await removeFolder(root)
    }
  }
}
