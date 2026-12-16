import type { View } from "effect/ui"
import type { DiffRow } from "../diff-rows.ts"
import { endingOn, lineNumber, type FileCode } from "../file-code.ts"
import {
  Glyph,
  stateOf,
  ViewerMessage,
  type H,
  type Level,
  type Loaded,
  type Message,
  type PlacedFinding,
  type ReviewRun,
  type Texts
} from "../kit.ts"
import { splitRows } from "../split-rows.ts"
import { Codicon } from "./icon.ts"
import type { Token } from "./syntax.ts"
import { threadExpanded, type Measure, type VscodeState } from "./state.ts"
import { Widget } from "./widget.ts"

export interface CodeContext {
  readonly texts: Texts
  readonly run: ReviewRun
  readonly loaded: Loaded
  readonly code: FileCode
  readonly tab: string
  readonly before: ReadonlyArray<ReadonlyArray<Token>>
  readonly after: ReadonlyArray<ReadonlyArray<Token>>
  readonly docked: boolean
  readonly measure: Measure | undefined
  readonly cursor: number
  readonly active: ReadonlySet<number>
}

export const isExpanded = (state: VscodeState, placed: PlacedFinding): boolean =>
  threadExpanded(state, placed.finding.guid, stateOf(placed.finding) === "open")

const TAB_SIZE = 4

const indentOf = (tokens: ReadonlyArray<Token>): number | undefined => {
  const text = tokens.map((token) => token.text).join("")

  if (text.trim() === "") return undefined

  const leading = /^[ \t]*/u.exec(text)?.[0] ?? ""

  return leading.split("").reduce((width, char) => (char === "\t" ? width + TAB_SIZE - (width % TAB_SIZE) : width + 1), 0)
}

const guideLevels = (lines: ReadonlyArray<ReadonlyArray<Token>>): ReadonlyArray<number> => {
  const indents = lines.map((line) => indentOf(line))

  return indents.map((indent, at) => {
    if (indent !== undefined) return Math.floor(indent / TAB_SIZE)

    const previous = indents.slice(0, at).findLast((value) => value !== undefined) ?? 0
    const next = indents.slice(at + 1).find((value) => value !== undefined) ?? 0

    return Math.floor(Math.min(previous, next) / TAB_SIZE)
  })
}

interface Piece {
  readonly text: string
  readonly kind: Token["kind"]
  readonly level: Level | undefined
}

const levelAt = (placed: ReadonlyArray<PlacedFinding>, line: number, character: number, length: number): Level | undefined =>
  placed.find((item) => {
    const { range } = item

    if (item.outOfRange || line < range.startLine || line > range.endLine) return false

    const start = line === range.startLine ? range.startCharacter : 0
    const end = line === range.endLine ? range.endCharacter : length

    return character >= start && character < end
  })?.finding.level

const pieces = (tokens: ReadonlyArray<Token>, line: number | null, placed: ReadonlyArray<PlacedFinding>): ReadonlyArray<Piece> => {
  const length = tokens.reduce((sum, token) => sum + token.text.length, 0)
  const out: Array<Piece> = []
  let offset = 0

  for (const token of tokens) {
    for (const char of token.text) {
      const level = line === null ? undefined : levelAt(placed, line, offset, length)
      const last = out.at(-1)

      if (last?.kind === token.kind && last.level === level) out[out.length - 1] = { ...last, text: last.text + char }
      else out.push({ text: char, kind: token.kind, level })

      offset += char.length
    }
  }

  return out
}

const LineText = (h: H, tokens: ReadonlyArray<Token>, line: number | null, placed: ReadonlyArray<PlacedFinding>, guides: number) =>
  h.span.class("line-text").children(
    tokens.length === 0 && guides > 0 ? h.span.class("indent-guides").style({ "--guides": String(guides) }) : null,
    pieces(tokens, line, placed).map((piece, at) =>
      h.span
        .key(`piece-${at}`)
        .class(`mtk-${piece.kind}`, piece.level !== undefined && `vs-range-decoration range-${piece.level}`)
        .children(piece.text)
    )
  )

const Glyphs = (h: H, context: CodeContext, line: number | null) =>
  h.td.class("glyph-margin").children(
    line === null
      ? []
      : endingOn(context.code.placed, line).map((item) => {
          const open = stateOf(item.finding) === "open"

          return h.button
            .key(item.finding.guid)
            .ref(Glyph.at(item.finding.guid))
            .class("comment-range-glyph", open ? "comment-thread-unresolved" : "comment-thread")
            .attrs({
              type: "button",
              "aria-expanded": isExpanded(context.loaded.vscode, item) ? "true" : "false",
              "aria-label": context.texts.vscode.glyph(line + 1)
            })
            .on("click", ViewerMessage.ToggledVscodeThread({ guid: item.finding.guid }))
            .children(Codicon(h, open ? "comment-unresolved" : "comment"))
        })
  )

const lineClick = (context: CodeContext, line: number | null): Message =>
  line === null ? ViewerMessage.ClosedVscodeMenu() : ViewerMessage.ClickedVscodeLine({ tab: context.tab, line })

const rowClass = (context: CodeContext, line: number | null): ReadonlyArray<string | false> =>
  line === null ? [] : [line === context.cursor && "current-line", context.active.has(line) && "range-active"]

export const DockedWidgets = (h: H, context: CodeContext, items: ReadonlyArray<PlacedFinding>, className: string) =>
  h.div
    .class("vs-zone-widgets", className)
    .children(
      items.map((item) =>
        Widget(h, context.texts, context.run, item, context.loaded, { rect: undefined, codeTop: 0, measure: context.measure })
      )
    )

const Zone = (h: H, context: CodeContext, line: number | null, columns: number, key: string) => {
  if (!context.docked || line === null) return null

  const placed = endingOn(context.code.placed, line).filter((item) => isExpanded(context.loaded.vscode, item))

  return placed.length === 0
    ? null
    : h.tr
        .key(`${key}-zone`)
        .class("vs-zone")
        .children(h.td.attr("colspan", String(columns)).children(DockedWidgets(h, context, placed, "")))
}

const levelsOf = (after: ReadonlyArray<ReadonlyArray<Token>>): ReadonlyArray<number> => guideLevels(after)

const SIGNS: Readonly<Record<DiffRow["kind"], string>> = { removed: "-", added: "+", context: "" }

interface Guides {
  readonly before: ReadonlyArray<number>
  readonly after: ReadonlyArray<number>
}

const UnifiedRow = (h: H, context: CodeContext, row: DiffRow, at: number, guides: Guides) => {
  const line = row.after
  const before = row.before ?? 0
  const tokens = line === null ? (context.before[before] ?? []) : (context.after[line] ?? [])
  const level = line === null ? (guides.before[before] ?? 0) : (guides.after[line] ?? 0)

  return h.tr
    .key(`row-${at}`)
    .class("view-line", row.kind !== "context" && `line-${row.kind}`, ...rowClass(context, line))
    .attrs({ "data-row": String(at), "data-line": line === null ? undefined : String(line) })
    .on("click", lineClick(context, line))
    .children(
      context.code.paired ? h.td.class("line-numbers original").children(lineNumber(row.before)) : null,
      h.td.class("line-numbers", line === context.cursor && "active-line-number").children(lineNumber(line)),
      Glyphs(h, context, line),
      context.code.paired ? h.td.class("diff-sign").children(SIGNS[row.kind]) : null,
      h.td.class("view-line-code").children(LineText(h, tokens, line, line === null ? [] : context.code.placed, level))
    )
}

export const UnifiedRows = (h: H, context: CodeContext): View.Children<Message, never> => {
  const guides = { before: levelsOf(context.before), after: levelsOf(context.after) }

  return context.code.rows.flatMap((row, at) => [
    UnifiedRow(h, context, row, at, guides),
    Zone(h, context, row.after, context.code.paired ? 5 : 3, `row-${at}`)
  ])
}

const SideCell = (h: H, context: CodeContext, row: DiffRow | null, side: "before" | "after", guides: ReadonlyArray<number>) => {
  if (row === null) return h.td.class("view-line-code", "diagonal-fill")

  const after = side === "after"
  const line = after ? row.after : row.before
  const tokens = line === null ? [] : ((after ? context.after : context.before)[line] ?? [])
  const level = line === null ? 0 : (guides[line] ?? 0)

  return h.td
    .class("view-line-code", row.kind !== "context" && `line-${row.kind}`)
    .children(LineText(h, tokens, after ? line : null, after ? context.code.placed : [], level))
}

export const SplitRows = (h: H, context: CodeContext): View.Children<Message, never> => {
  const guides = levelsOf(context.after)
  const beforeGuides = levelsOf(context.before)

  return splitRows(context.code.rows).flatMap((pair, at) => {
    const line = pair.after?.after ?? null

    return [
      h.tr
        .key(`split-${at}`)
        .class("view-line", ...rowClass(context, line))
        .attrs({ "data-row": String(at), "data-line": line === null ? undefined : String(line) })
        .on("click", lineClick(context, line))
        .children(
          h.td
            .class("line-numbers original", pair.before?.kind === "removed" && "line-removed")
            .children(lineNumber(pair.before?.before ?? null)),
          SideCell(h, context, pair.before, "before", beforeGuides),
          h.td
            .class("line-numbers modified", line === context.cursor && "active-line-number", pair.after?.kind === "added" && "line-added")
            .children(lineNumber(line)),
          Glyphs(h, context, line),
          SideCell(h, context, pair.after, "after", guides)
        ),
      Zone(h, context, line, 5, `split-${at}`)
    ]
  })
}
