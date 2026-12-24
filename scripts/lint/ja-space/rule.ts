import { extname } from "node:path"
import { commentsOf, hasCommentSyntax } from "../shared/comments.ts"
import type { LocatedFinding } from "../shared/files.ts"
import { lineColumnAt } from "../shared/text.ts"

const FORBIDDEN_SPACE = /(?<=[ぁ-んァ-ヶー一-鿿\u3000-〿！-～]) (?=\w)|(?<=(?<![\w.-])\w[\w.-]*) (?=[ぁ-んァ-ヶー一-鿿\u3000-〿！-～])/gu

const URL_TEXT = /\b(?:https?|ftp|mailto):[^\s<>"'`)\]]+/giu
const ISSUE_REFERENCE_SPACE = /(?<=#\d+) /gu

const FRONT_MATTER = /^---[ \t\r]*\n(?:[^\n]*\n)*?(?:---|\.{3})[ \t\r]*(?=\n|$)/u
const FENCED_CODE = /^ {0,3}(`{3,}(?![^\n]*`)|~{3,})[^\n]*(?:\n[\s\S]*?^ {0,3}\1[`~]*[ \t\r]*$|[\s\S]*)/gmu
const INDENTED_CODE = /(?<=^[ \t\r]*\n) {4,}\S[^\n]*(?:\n {4,}\S[^\n]*)*/gmu
const CODE_SPAN = /(?<!`)(`+)(?!`)(?:(?!\n[ \t\r]*\n)[\s\S])*?(?<!`)\1(?!`)/gu
const LIST_MARKER_SPACE = /(?<=^[ >#*+-]*\d+\.) /gmu

const SPACE_MESSAGE =
  "remove the space between Japanese and ASCII, because the renderer decides the spacing (node scripts/lint/ja-space/cli.ts --fix)"

const HTML_CODE = /<!--[\s\S]*?(?:-->|$)|<(script|style)\b[\s\S]*?(?:<\/\1\s*>|$)/giu
const HTML_TAG = /<(?:"[^"]*"|'[^']*'|[^>"'])*>/gu
const ATTRIBUTE_VALUE = /("[^"]*"|'[^']*')/u

const blank = (text: string): string => text.replaceAll(/[^\n]+/gu, (run) => "\0".repeat(run.length))

const markdownProse = (source: string): string =>
  source
    .replace(FRONT_MATTER, blank)
    .replaceAll(FENCED_CODE, blank)
    .replaceAll(INDENTED_CODE, blank)
    .replaceAll(CODE_SPAN, (span) => `x${blank(span.slice(1, -1))}x`)
    .replaceAll(LIST_MARKER_SPACE, blank)

const htmlProse = (source: string): string =>
  source.replaceAll(HTML_CODE, blank).replaceAll(HTML_TAG, (tag) =>
    tag
      .split(ATTRIBUTE_VALUE)
      .map((part) => (ATTRIBUTE_VALUE.test(part) ? part : blank(part)))
      .join("")
  )

const commentProse = (path: string, source: string, view: string): string => {
  const comments = commentsOf(path, source)

  return comments.map(({ start, end }, index) => blank(view.slice(comments[index - 1]?.end ?? 0, start)) + view.slice(start, end)).join("")
}

const proseOf = (path: string, source: string): string => {
  const view = source.replaceAll(URL_TEXT, blank).replaceAll(ISSUE_REFERENCE_SPACE, blank)

  switch (extname(path).toLowerCase()) {
    case ".md":
      return markdownProse(view)
    case ".html":
      return htmlProse(view)
    case ".json":
      return view
    default:
      return commentProse(path, source, view)
  }
}

const forbiddenSpaces = (path: string, source: string): ReadonlyArray<number> =>
  Array.from(proseOf(path, source).matchAll(FORBIDDEN_SPACE), ({ index }) => index)

export const hasProse = (path: string): boolean => [".md", ".json"].includes(extname(path).toLowerCase()) || hasCommentSyntax(path)

export const findJaSpaces = (path: string, source: string): ReadonlyArray<LocatedFinding> =>
  forbiddenSpaces(path, source).map((index) => {
    const { line, column } = lineColumnAt(source, index)

    return { line, column, message: SPACE_MESSAGE }
  })

export const removeJaSpaces = (path: string, source: string): string => {
  const removed = new Set(forbiddenSpaces(path, source))

  return Array.from({ length: source.length }, (_, index) => (removed.has(index) ? "" : source.charAt(index))).join("")
}
