import * as vscode from "vscode"
import { Effect } from "effect"

export const openSettings = (extensionId: string): Effect.Effect<void> =>
  Effect.promise(() => vscode.commands.executeCommand("workbench.action.openSettings", `@ext:${extensionId}`))
