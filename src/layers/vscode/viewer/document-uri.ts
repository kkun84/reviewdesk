import { Option, Schema } from "effect"
import * as vscode from "vscode"
import { baseName } from "../../../core/paths.ts"
import { RESULT_EXTENSION } from "../../../core/review-run.ts"

export const SCHEME = "swarm-review"

export interface RunRef {
  readonly folder: string
  readonly file: string
}

export interface ArtifactRef extends RunRef {
  readonly kind: "artifact"
  readonly artifact: number | null
}

interface OverviewRef extends RunRef {
  readonly kind: "overview"
}

export type DocumentRef = ArtifactRef | OverviewRef

const documentUri = (ref: DocumentRef, displayPath: string): vscode.Uri =>
  vscode.Uri.from({
    scheme: SCHEME,
    path: `/${baseName(ref.file).slice(0, -RESULT_EXTENSION.length)}/${displayPath}`,
    query: JSON.stringify(ref)
  })

export const artifactUri = (run: RunRef, artifact: number | null, displayPath: string): vscode.Uri =>
  documentUri({ kind: "artifact", folder: run.folder, file: run.file, artifact }, displayPath)

export const overviewUri = (run: RunRef, title: string): vscode.Uri =>
  documentUri({ kind: "overview", folder: run.folder, file: run.file }, `${title}.md`)

const DocumentQuery = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal("artifact"), folder: Schema.String, file: Schema.String, artifact: Schema.NullOr(Schema.Int) }),
    Schema.Struct({ kind: Schema.Literal("overview"), folder: Schema.String, file: Schema.String })
  ])
)

const decodeQuery = Schema.decodeUnknownOption(DocumentQuery)

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined =>
  uri.scheme === SCHEME ? Option.getOrUndefined(decodeQuery(uri.query)) : undefined

export const parseArtifactUri = (uri: vscode.Uri): ArtifactRef | undefined => {
  const ref = parseDocumentUri(uri)

  return ref?.kind === "artifact" ? ref : undefined
}
