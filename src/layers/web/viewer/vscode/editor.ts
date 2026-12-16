import { Mount, type View } from "effect/ui"
import { ColumnHeads } from "../code-view.ts"
import { fileCode, flaggedLines, linesOf, type FileCode } from "../file-code.ts"
import { Editor, filesWithFindings, ViewerMessage, type H, type Loaded, type Message, type ReviewRun, type Texts } from "../kit.ts"
import { DockedWidgets, isExpanded, SplitRows, UnifiedRows, type CodeContext } from "./code-rows.ts"
import { MeasureEditor } from "./measure.ts"
import {
  anchorOf,
  connectorPath,
  defaultWidth,
  GAP,
  isDocked,
  outlinePath,
  placeWidgets,
  SCROLLBAR_WIDTH,
  WIDGET_RADIUS,
  type Rect
} from "./placement.ts"
import { sizeOf, type Measure, type VscodeState } from "./state.ts"
import { languageOf, tokenizeLines } from "./syntax.ts"
import { Widget } from "./widget.ts"

const CORNER = 4

const NO_BOX = { width: 320, natural: 320, height: 150, head: 31 }

const union = (rects: ReadonlyArray<Rect>): Rect | undefined => {
  if (rects.length === 0) return undefined

  const left = Math.min(...rects.map((rect) => rect.left))
  const top = Math.min(...rects.map((rect) => rect.top))

  return {
    left,
    top,
    width: Math.max(...rects.map((rect) => rect.left + rect.width)) - left,
    height: Math.max(...rects.map((rect) => rect.top + rect.height)) - top
  }
}

const widthOf = (state: VscodeState, guid: string, measure: Measure, natural: number): number => {
  const available = measure.width - SCROLLBAR_WIDTH - measure.contentLeft - 2 * GAP
  const own = state.chosen[guid]?.width

  return own === undefined || own === null
    ? defaultWidth(measure.width - measure.contentLeft, available, sizeOf(state, guid).width, natural)
    : Math.min(own, available)
}

const Floating = (h: H, context: CodeContext, measure: Measure) => {
  const state = context.loaded.vscode
  const shown = context.code.placed.filter((item) => !item.outOfRange && isExpanded(state, item))
  const right = measure.width - SCROLLBAR_WIDTH

  const requests = shown.flatMap((item) => {
    const code = union(measure.ranges[item.finding.guid] ?? [])
    const chosen = sizeOf(state, item.finding.guid)
    const box = measure.boxes[item.finding.guid] ?? NO_BOX
    const width = widthOf(state, item.finding.guid, measure, box.natural)

    return code === undefined
      ? []
      : [
          {
            key: item.finding.guid,
            code,
            size: { width, height: box.height },
            chosen: chosen.left === null ? undefined : { left: chosen.left, offsetTop: chosen.offsetTop }
          }
        ]
  })

  const height = Math.max(measure.height, measure.scrollHeight, ...measure.rows.map((row) => row.bottom))
  const placed = placeWidgets(requests, { left: measure.contentLeft, right, height }, { rows: measure.rows })

  const codeTops = new Map(shown.map((item) => [item.finding.guid, union(measure.ranges[item.finding.guid] ?? [])?.top ?? 0]))

  const others = shown.flatMap((item) => {
    const rect = placed.get(item.finding.guid)

    return rect === undefined
      ? []
      : [{ guid: item.finding.guid, left: rect.left, offsetTop: rect.top - (codeTops.get(item.finding.guid) ?? 0) }]
  })

  return h.div.class("vs-overlays").children(
    h.svg
      .class("comment-thread-floating-connector")
      .attrs({ "aria-hidden": "true", width: String(measure.width), height: String(height) })
      .children(
        shown.flatMap((item) => {
          const rect = placed.get(item.finding.guid)
          const lines = measure.ranges[item.finding.guid] ?? []
          const head = (measure.boxes[item.finding.guid] ?? NO_BOX).head
          const tone = [item.finding.guid === state.front && "active", stateOf(item)].filter((part) => part !== false).join(" ")

          return rect === undefined
            ? []
            : [
                h.path.key(`${item.finding.guid}-outline`).attrs({ class: `code-outline ${tone}`, d: outlinePath(lines, CORNER) }),
                h.path.key(`${item.finding.guid}-line`).attrs({
                  class: `connector-line ${tone}`,
                  d: connectorPath(lines, anchorOf(lines, rect, head / 2, WIDGET_RADIUS), CORNER)
                })
              ]
        })
      ),
    shown.map((item) => {
      const rect = placed.get(item.finding.guid)

      return Widget(h, context.texts, context.run, item, context.loaded, {
        rect: rect ?? { left: measure.contentLeft, top: 0, width: 320, height: 150 },
        codeTop: codeTops.get(item.finding.guid) ?? 0,
        measure,
        others
      })
    })
  )
}

const stateOf = (item: CodeContext["code"]["placed"][number]): string =>
  (item.finding.replies.findLast((reply) => reply.state !== undefined)?.state ?? "open") === "open" ? "unresolved" : "resolved"

const columnNames = (texts: Texts, code: FileCode, split: boolean): ReadonlyArray<string> => {
  if (!code.paired) return [texts.column.line, texts.vscode.panelTabs.comments, texts.column.code]

  return split
    ? [texts.column.before, texts.vscode.overview.before, texts.column.after, texts.vscode.panelTabs.comments, texts.vscode.overview.after]
    : [texts.column.before, texts.column.after, texts.vscode.panelTabs.comments, texts.column.change, texts.column.code]
}

const rangeSpecs = (code: FileCode, state: VscodeState) =>
  code.placed
    .filter((item) => !item.outOfRange && isExpanded(state, item))
    .map((item) => ({
      key: item.finding.guid,
      startLine: item.range.startLine,
      startCharacter: item.range.startCharacter,
      endLine: item.range.endLine,
      endCharacter: item.range.endCharacter
    }))

const EditorBody = (h: H, context: CodeContext, group: number, split: boolean) => {
  const measure = context.loaded.vscode.measures[String(group)]
  const floating = measure !== undefined && !context.docked

  return h.div
    .class("vs-lines-wrap", split && "side-by-side")
    .onMount(
      MeasureEditor({ ranges: rangeSpecs(context.code, context.loaded.vscode), revision: context.tab }).pipe(
        Mount.map((value) => ViewerMessage.MeasuredVscodeEditor({ group, measure: value }))
      )
    )
    .children(
      h.div.class("vs-hscroll").children(
        h.table
          .class("vs-lines", split && "vs-split")
          .attr("aria-label", context.texts.code)
          .children(
            ColumnHeads(h, columnNames(context.texts, context.code, split)),
            h.tbody(split ? SplitRows(h, context) : UnifiedRows(h, context))
          )
      ),
      floating ? Floating(h, context, measure) : null
    )
}

const outside = (h: H, context: CodeContext) => {
  const items = context.code.placed.filter((item) => item.outOfRange)

  return items.length === 0 ? null : DockedWidgets(h, context, items, "vs-outside")
}

export const FileEditor = (
  h: H,
  texts: Texts,
  run: ReviewRun,
  index: number,
  loaded: Loaded,
  group: number
): View.Children<Message, never> => {
  const file = filesWithFindings(run)[index]

  if (file === undefined) return []

  const code = fileCode(run, file)
  const language = languageOf(file.path)
  const tab = `file-${index}`
  const measure = loaded.vscode.measures[String(group)]
  const front = code.placed.find((item) => item.finding.guid === loaded.vscode.front)

  const context: CodeContext = {
    texts,
    run,
    loaded,
    code,
    tab,
    before: tokenizeLines(linesOf(run, code.before), language),
    after: tokenizeLines(linesOf(run, code.after), language),
    docked: measure === undefined || isDocked(measure.width, measure.charWidth),
    measure,
    cursor: loaded.vscode.cursors[tab]?.line ?? 0,
    active: front === undefined ? new Set() : flaggedLines([front])
  }

  return [outside(h, context), EditorBody(h, context, group, code.paired && !loaded.vscode.inline)]
}

export const TextEditor = (h: H, texts: Texts, run: ReviewRun, path: string, text: string, loaded: Loaded, group: number) => {
  const lines = text.split(/\r\n|\r|\n/u)
  const tab = `criterion-${path}`

  const code: FileCode = {
    name: path,
    paired: false,
    before: null,
    after: null,
    rows: lines.map((line, at) => ({ kind: "context", before: at, after: at, text: line })),
    placed: []
  }

  const tokens = tokenizeLines(lines, languageOf(path))

  const context: CodeContext = {
    texts,
    run,
    loaded,
    code,
    tab,
    before: tokens,
    after: tokens,
    docked: true,
    measure: undefined,
    cursor: loaded.vscode.cursors[tab]?.line ?? 0,
    active: new Set()
  }

  return EditorBody(h, context, group, false)
}

export const EditorRegion = (h: H, label: string, group: number, tab: string, content: View.Children<Message, never>) =>
  h.div
    .ref(Editor.at(group))
    .class("vs-editor-scroll")
    .attrs({ role: "region", tabindex: "0", "aria-label": label })
    .on("keydown", ({ key }) =>
      ["ArrowUp", "ArrowDown", "PageUp", "PageDown"].includes(key) ? ViewerMessage.PressedVscodeEditorKey({ tab, key }) : undefined
    )
    .children(content)
