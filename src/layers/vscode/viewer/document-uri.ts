import * as vscode from "vscode"
import {
  DOCUMENT_SCHEME,
  documentAuthority,
  documentPath,
  documentRef,
  type DocumentRef,
  type FileLocation
} from "../../../core/document-ref.ts"

export const fileUri = (source: string, location: FileLocation): vscode.Uri =>
  vscode.Uri.from({ scheme: DOCUMENT_SCHEME, authority: documentAuthority(source), path: documentPath(location) })

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined =>
  uri.scheme === DOCUMENT_SCHEME ? documentRef(uri.authority, uri.path) : undefined
