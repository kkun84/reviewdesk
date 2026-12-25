import * as vscode from "vscode"
import { documentAuthority, documentPath, documentRef, type DocumentRef, type FileLocation } from "../../../core/document-ref.ts"

export const SCHEME = "reviewdesk"

export const fileUri = (source: string, location: FileLocation): vscode.Uri =>
  vscode.Uri.from({ scheme: SCHEME, authority: documentAuthority(source), path: documentPath(location) })

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined =>
  uri.scheme === SCHEME ? documentRef(uri.authority, uri.path) : undefined
