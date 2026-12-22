import type * as vscode from "vscode"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { RunCache } from "../../layers/vscode/viewer/run-cache.ts"
import { commands, registerAll, type AppRuntime } from "./commands.ts"
import { findingCommands } from "./finding-commands.ts"
import { runCommands } from "./run-commands.ts"

export const registerCommands = (
  runtime: AppRuntime,
  cache: RunCache,
  comments: FindingComments,
  extensionId: string
): ReadonlyArray<vscode.Disposable> =>
  registerAll(runtime, [...commands(cache, extensionId), ...runCommands(), ...findingCommands(cache, comments)])
