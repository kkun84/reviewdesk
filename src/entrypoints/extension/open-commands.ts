import * as vscode from "vscode"
import { Schema } from "effect"
import type { FindingComments } from "../../layers/vscode/viewer/finding-comments.ts"
import { snapshotFolder } from "../../layers/vscode/viewer/fold-lines.ts"
import { openOverview, openOverviewCriterion } from "../../layers/vscode/viewer/open.ts"
import { snapshotOpener } from "../../layers/vscode/viewer/open-snapshot.ts"
import { openSettings } from "../../layers/vscode/viewer/open-settings.ts"
import { openWorkspaceFile } from "../../layers/vscode/viewer/workspace-file.ts"
import type { RunStore } from "../../services/run-store.ts"
import { defineCommand } from "./commands.ts"

const SnapshotArgs = Schema.Struct({
  source: Schema.String,
  artifact: Schema.optional(Schema.Finite),
  pair: Schema.optional(Schema.Finite),
  line: Schema.optional(Schema.Finite)
})

const CriterionArgs = Schema.Struct({ source: Schema.String, criterion: Schema.String })

const UriArg = Schema.declare((input): input is vscode.Uri => input instanceof vscode.Uri)

export const openCommands = (store: RunStore, comments: FindingComments, extensionId: string) => [
  defineCommand("reviewdesk.openSettings", "settings.open", Schema.Unknown, () => openSettings(extensionId)),
  defineCommand("reviewdesk.open", "snapshot.open", SnapshotArgs, snapshotOpener(store, snapshotFolder(store, comments))),
  defineCommand("reviewdesk.openOverviewCriterion", "criterion.open", CriterionArgs, (target) => openOverviewCriterion(store, target)),
  defineCommand("reviewdesk.openFileOverview", "run.open", UriArg, openOverview),
  defineCommand("reviewdesk.openWorkspaceFile", "workspace-file.open", UriArg, (uri) => openWorkspaceFile(store, uri))
]
