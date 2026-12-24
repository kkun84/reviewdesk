import { Result } from "effect"
import { bothSides, fail, type Read } from "./json-reader.ts"
import { isSafeRelativePath, normalizePath } from "./paths.ts"
import type { DiffSide } from "./review-run.ts"
import { decodeText } from "./text.ts"

export type ChangedLines = ReadonlyMap<string, ReadonlyArray<number>>

export interface FilePair {
  readonly before: string | null
  readonly after: string | null
}

interface Block {
  readonly start: number
  readonly lines: ReadonlyArray<string>
}

type Blocks = { readonly [side in DiffSide]: ReadonlyArray<Block> }

export interface PatchedFile extends FilePair {
  readonly blocks: Blocks
}

type PatchResult =
  | { readonly ok: true; readonly changed: ChangedLines; readonly files: ReadonlyArray<PatchedFile> }
  | { readonly ok: false; readonly errors: ReadonlyArray<string> }

const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/u
const LINK_OR_SUBMODULE = /^(?:(?:new|deleted) file mode|index \S+) (?:120000|160000)$/u
const NO_FILE = "/dev/null"
const LINE_END = /\r?\n/u
const HEADER_MARK = "--- ".length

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

const readPath = (header: string, path: string, side: string): Read<string | null> => {
  const rest = header.slice(HEADER_MARK)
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
      : fail(path, `${side}のファイルが、状態のフォルダからの相対パスではありません(${text})`)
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

const NO_LINE = "\0"

interface Hunk {
  readonly before: Block
  readonly after: Block
  readonly added: ReadonlyArray<number>
  readonly next: number
  readonly complete: boolean
}

const readHunk = (lines: ReadonlyArray<string>, start: number, header: RegExpExecArray): Hunk => {
  const beforeLines: Array<string> = []
  const afterLines: Array<string> = []
  const added: Array<number> = []
  const before = { start: Number(header[1]), lines: beforeLines }
  const after = { start: Number(header[3]), lines: afterLines }
  const beforeCount = count(header[2])
  const afterCount = count(header[4])
  let at = start

  while (beforeLines.length < beforeCount || afterLines.length < afterCount) {
    const line = lines[at] ?? NO_LINE
    const move = MOVES.get(line === "" ? " " : line.charAt(0))

    if (move === undefined || beforeLines.length + move.before > beforeCount || afterLines.length + move.after > afterCount) {
      return { before, after, added, next: at, complete: false }
    }

    if (line.startsWith("+")) added.push(after.start + afterLines.length)

    if (move.before === 1) beforeLines.push(line.slice(1))

    if (move.after === 1) afterLines.push(line.slice(1))

    at += 1
  }

  return { before, after, added, next: at, complete: true }
}

const NO_HEADER = Symbol("no header")

interface OpenFile extends FilePair {
  readonly isText: boolean
  readonly hunks: Array<Hunk>
}

type HunkFile = OpenFile | null | typeof NO_HEADER

const isTextPair = (lines: ReadonlyArray<string>, at: number, { before, after }: FilePair): boolean =>
  (before ?? after) !== null && !lines.slice(Math.max(0, at - 2), at).some((line) => LINK_OR_SUBMODULE.test(line))

const fileHeaderAt = (lines: ReadonlyArray<string>, at: number): Result.Result<OpenFile, ReadonlyArray<string>> | undefined => {
  const line = lines[at] ?? ""
  const following = lines[at + 1] ?? ""

  if (!line.startsWith("--- ") || !following.startsWith("+++ ")) return undefined

  return Result.map(bothSides(readPath(line, `${at + 1}行目`, "変更前"), readPath(following, `${at + 2}行目`, "変更後")), (pair) => ({
    ...pair,
    isText: isTextPair(lines, at, pair),
    hunks: []
  }))
}

const hunkError = (hunk: Hunk, file: HunkFile, at: number): string | null => {
  if (!hunk.complete) {
    return `${at + 1}行目: ハンクの行数がヘッダーの指定より少ないか、+、-、空白以外で始まる行が含まれています`
  }

  return file === NO_HEADER ? `${at + 1}行目: ハンクの前に、---と+++の行がありません` : null
}

const changedLinesOf = (files: ReadonlyArray<OpenFile>): ChangedLines => {
  const changed = new Map<string, Set<number>>()

  for (const { after, hunks } of files) {
    const added = hunks.flatMap((hunk) => hunk.added)

    if (after !== null && added.length > 0) changed.set(after, new Set([...(changed.get(after) ?? []), ...added]))
  }

  return new Map([...changed].map(([path, lineSet]) => [path, [...lineSet].toSorted((a, b) => a - b)]))
}

const patchedFile = ({ before, after, hunks }: OpenFile): PatchedFile => ({
  before,
  after,
  blocks: { before: hunks.map((hunk) => hunk.before), after: hunks.map((hunk) => hunk.after) }
})

export const parsePatch = (text: string): PatchResult => {
  const lines = text.replace(/\r?\n$/u, "").split(LINE_END)
  const files: Array<OpenFile> = []
  const errors: Array<string> = []
  let file: HunkFile = NO_HEADER
  let at = 0

  while (at < lines.length) {
    const fileHeader = fileHeaderAt(lines, at)

    if (fileHeader !== undefined) {
      file = Result.getOrNull(fileHeader)

      if (Result.isSuccess(fileHeader)) {
        files.push(fileHeader.success)
      } else {
        errors.push(...fileHeader.failure)
      }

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

    if (error !== null) {
      errors.push(error)
    } else if (file !== null && file !== NO_HEADER) {
      file.hunks.push(hunk)
    }

    at = hunk.next
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, changed: changedLinesOf(files), files: files.flatMap((item) => (item.isText ? [patchedFile(item)] : [])) }
}

const KEYWORD = /\$([A-Za-z]+):[^$]*\$/gu

const comparable = (line: string): string => line.replace(/^\u{FEFF}/u, "").replaceAll(KEYWORD, "$$$1$$")

export const differingLine = (blocks: ReadonlyArray<Block>, text: string): number | undefined => {
  const lines = text.split(LINE_END)

  for (const block of blocks) {
    const at = block.lines.findIndex((line, index) => {
      const current = lines[block.start - 1 + index]

      return current === undefined || comparable(current) !== comparable(line)
    })

    if (at !== -1) return block.start + at
  }

  return undefined
}
