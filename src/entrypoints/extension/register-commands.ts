import type * as vscode from "vscode"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { RunStore } from "../../services/run-store.ts"
import { commands, registerAll, type AppRuntime } from "./commands.ts"
import { findingCommands } from "./finding-commands.ts"
import { runCommands } from "./run-commands.ts"

export const registerCommands = (
  runtime: AppRuntime,
  store: RunStore,
  comments: FindingComments,
  extensionId: string
): ReadonlyArray<vscode.Disposable> =>
  registerAll(runtime, [...commands(store, extensionId), ...runCommands(store), ...findingCommands(store, comments)])
