import * as vscode from "vscode"
import { documentAuthority, documentPath, documentRef, type DocumentRef, type FileLocation } from "../../../core/document-ref.ts"
import { SCHEME } from "../contribution-names.ts"

export const fileUri = (source: string, location: FileLocation): vscode.Uri =>
  vscode.Uri.from({ scheme: SCHEME, authority: documentAuthority(source), path: documentPath(location) })

export const isDocumentUri = (uri: vscode.Uri): boolean => uri.scheme === SCHEME

export const parseDocumentUri = (uri: vscode.Uri): DocumentRef | undefined =>
  isDocumentUri(uri) ? documentRef(uri.authority, uri.path) : undefined
