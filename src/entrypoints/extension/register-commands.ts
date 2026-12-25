import type * as vscode from "vscode"
import type { AppRuntime } from "../../layers/vscode/index.ts"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import type { RunStore } from "../../services/run-store.ts"
import { registerAll } from "./commands.ts"
import { findingCommands } from "./finding-commands.ts"
import { openCommands } from "./open-commands.ts"
import { runCommands } from "./run-commands.ts"

export const registerCommands = (
  runtime: AppRuntime,
  store: RunStore,
  comments: FindingComments,
  extensionId: string
): ReadonlyArray<vscode.Disposable> =>
  registerAll(runtime, [...openCommands(store, comments, extensionId), ...runCommands(store), ...findingCommands(store, comments)])
