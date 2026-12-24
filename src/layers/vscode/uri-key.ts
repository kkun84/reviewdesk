import type * as vscode from "vscode"

const CASE_INSENSITIVE_FILES = process.platform === "win32" || process.platform === "darwin"

export const uriKey = ({ scheme, authority, path }: vscode.Uri): string => {
  const key = `${scheme}://${authority}${path.endsWith("/") ? path.slice(0, -1) : path}`

  return CASE_INSENSITIVE_FILES ? key.toLowerCase() : key
}
