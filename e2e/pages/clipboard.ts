import type { ElectronApplication, Locator, Page } from "@playwright/test"
import { chooseFromRunMenu } from "./workbench.ts"

interface ElectronClipboard {
  readonly clipboard: { readonly readText: () => string; readonly writeText: (text: string) => void }
}

export interface Clipboard {
  readonly readText: () => Promise<string>
  readonly writeText: (text: string) => Promise<void>
  readonly copyReviewResult: (run: Locator) => Promise<void>
  readonly importReplies: (run: Locator) => Promise<void>
}

export const systemClipboard = (app: ElectronApplication, window: Page): Clipboard => ({
  readText: () => app.evaluate(({ clipboard }: ElectronClipboard) => clipboard.readText()),
  writeText: (text) =>
    app.evaluate(({ clipboard }: ElectronClipboard, written: string) => {
      clipboard.writeText(written)
    }, text),
  copyReviewResult: (run) => chooseFromRunMenu(window, run, "Copy Review Result"),
  importReplies: (run) => chooseFromRunMenu(window, run, "Import Replies from Clipboard")
})
