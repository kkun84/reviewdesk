import { Result } from "effect"
import { fail, type Read } from "./json-reader.ts"
import { isSafeRelativePath, normalizePath } from "./paths.ts"
import { decodeText, splitLines } from "./text.ts"

interface PatchLine {
  readonly number: number
  readonly text: string
}

interface PatchedFile {
  readonly added: ReadonlyArray<number>
  readonly lines: ReadonlyArray<PatchLine>
}

export type PatchedFiles = ReadonlyMap<string, PatchedFile>

type PatchResult = { readonly ok: true; readonly files: PatchedFiles } | { readonly ok: false; readonly errors: ReadonlyArray<string> }

const HUNK_HEADER = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u
const NO_FILE = "/dev/null"

const ESCAPES: ReadonlyMap<string, number> = new Map([
  ["a", 7],
  ["b", 8],
  ["t", 9],
  ["n", 10],
  ["v", 11],
  ["f", 12],
  ["r", 13],
  ['"', 34],
  ["\\", 92]
])

const unquote = (quoted: string, path: string): Read<string> => {
  const bytes: Array<number> = []
  const encoder = new TextEncoder()
  let at = 1

  while (at < quoted.length) {
    const char = String.fromCodePoint(quoted.codePointAt(at) ?? 0)

    if (char === '"') {
      return at === quoted.length - 1
        ? Result.mapError(decodeText(new Uint8Array(bytes)), (detail) => `${path}: ${detail}`)
        : fail(path, "引用符の後に文字があります")
    }

    if (char !== "\\") {
      bytes.push(...encoder.encode(char))
      at += char.length
      continue
    }

    const octal = /^[0-7]{3}/u.exec(quoted.slice(at + 1))
    const escaped = ESCAPES.get(quoted.charAt(at + 1))

    if (octal !== null) {
      bytes.push(Number.parseInt(octal[0], 8))
      at += 4
    } else if (escaped === undefined) {
      return fail(path, `読めないエスケープです(${quoted.slice(at, at + 2)})`)
    } else {
      bytes.push(escaped)
      at += 2
    }
  }

  return fail(path, "引用符が閉じていません")
}

const afterPath = (header: string, path: string): Read<string | null> => {
  const rest = header.slice("+++ ".length)
  const tab = rest.indexOf("\t")

  const name = rest.startsWith('"')
    ? unquote(rest.slice(0, rest.lastIndexOf('"') + 1), path)
    : Result.succeed(tab === -1 ? rest : rest.slice(0, tab))

  return Result.flatMap(name, (text) => {
    if (text === NO_FILE) {
      return Result.succeed(null)
    }

    const normalized = normalizePath(text)

    return isSafeRelativePath(normalized)
      ? Result.succeed(normalized)
      : fail(path, `変更後のファイルが、状態のフォルダからの相対パスではありません(${text})`)
  })
}

const count = (text: string | undefined): number => (text === undefined ? 1 : Number(text))

interface Move {
  readonly before: number
  readonly after: number
}

const MOVES: ReadonlyMap<string, Move> = new Map([
  ["+", { before: 0, after: 1 }],
  ["-", { before: 1, after: 0 }],
  [" ", { before: 1, after: 1 }],
  ["\\", { before: 0, after: 0 }]
])

const moveOf = (body: string | undefined): Move | undefined =>
  body === undefined ? undefined : MOVES.get(body === "" ? " " : body.charAt(0))

interface Hunk extends PatchedFile {
  readonly next: number
  readonly complete: boolean
}

const readHunk = (lines: ReadonlyArray<string>, start: number, header: RegExpExecArray): Hunk => {
  let beforeLeft = count(header[1])
  let afterLeft = count(header[3])
  let number = Number(header[2])
  let at = start
  const added: Array<number> = []
  const after: Array<PatchLine> = []

  while (beforeLeft > 0 || afterLeft > 0) {
    const line = lines[at]
    const move = moveOf(line)

    if (line === undefined || move === undefined || move.before > beforeLeft || move.after > afterLeft) {
      return { added, lines: after, next: at, complete: false }
    }

    if (move.before === 0 && move.after === 1) added.push(number)

    if (move.after === 1) after.push({ number, text: line.slice(1) })

    number += move.after
    beforeLeft -= move.before
    afterLeft -= move.after
    at += 1
  }

  return { added, lines: after, next: at, complete: true }
}

const NO_HEADER = Symbol("no header")

type HunkFile = string | null | typeof NO_HEADER

const fileHeaderAt = (lines: ReadonlyArray<string>, at: number): Read<string | null> | undefined => {
  const following = lines[at + 1] ?? ""

  return (lines[at] ?? "").startsWith("--- ") && following.startsWith("+++ ") ? afterPath(following, `${at + 2}行目`) : undefined
}

const hunkError = (hunk: Hunk, file: HunkFile, at: number): string | null => {
  if (!hunk.complete) {
    return `${at + 1}行目: ハンクの行数がヘッダーの指定より少ないか、+、-、空白以外で始まる行が含まれています`
  }

  return file === NO_HEADER ? `${at + 1}行目: ハンクの前に、---と+++の行がありません` : null
}

const record = (hunksOf: Map<string, Array<Hunk>>, file: HunkFile, hunk: Hunk): void => {
  if (file === null || file === NO_HEADER) return

  const hunks = hunksOf.get(file) ?? []
  hunksOf.set(file, hunks)
  hunks.push(hunk)
}

const patchedFile = (hunks: ReadonlyArray<Hunk>): PatchedFile => ({
  added: [...new Set(hunks.flatMap((hunk) => hunk.added))].toSorted((a, b) => a - b),
  lines: hunks.flatMap((hunk) => hunk.lines)
})

const withAddedLines = (hunksOf: ReadonlyMap<string, ReadonlyArray<Hunk>>): PatchedFiles =>
  new Map(
    [...hunksOf].flatMap(([path, hunks]) => {
      const file = patchedFile(hunks)

      return file.added.length === 0 ? [] : [[path, file] as const]
    })
  )

export const parsePatch = (text: string): PatchResult => {
  const lines = text.replace(/\r?\n$/u, "").split(/\r?\n/u)
  const hunksOf = new Map<string, Array<Hunk>>()
  const errors: Array<string> = []
  let file: HunkFile = NO_HEADER
  let at = 0

  while (at < lines.length) {
    const fileHeader = fileHeaderAt(lines, at)

    if (fileHeader !== undefined) {
      file = Result.getOrNull(fileHeader)

      if (Result.isFailure(fileHeader)) errors.push(fileHeader.failure)

      at += 2
      continue
    }

    const header = HUNK_HEADER.exec(lines[at] ?? "")

    if (header === null) {
      at += 1
      continue
    }

    const hunk = readHunk(lines, at + 1, header)
    const error = hunkError(hunk, file, at)

    if (error === null) {
      record(hunksOf, file, hunk)
    } else {
      errors.push(error)
    }

    at = hunk.next
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, files: withAddedLines(hunksOf) }
}

const EXPANDED_KEYWORD = /\$([A-Za-z0-9_]+):[^$]*\$/gu

const comparable = (line: string): string => line.replace(/^\u{FEFF}/u, "").replaceAll(EXPANDED_KEYWORD, "$$$1$$")

export const differingLine = (patchLines: ReadonlyArray<PatchLine>, contents: string): number | undefined => {
  const lines = splitLines(contents)

  return patchLines.find(({ number, text }) => {
    const line = lines[number - 1]

    return line === undefined || comparable(line) !== comparable(text)
  })?.number
}
