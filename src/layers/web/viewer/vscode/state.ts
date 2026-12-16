import { Schema } from "effect"
import { toggled } from "../tree-nav.ts"
import { GAP, MIN_WIDTH } from "./placement.ts"

const Chosen = Schema.Struct({
  left: Schema.NullOr(Schema.Finite),
  offsetTop: Schema.NullOr(Schema.Finite),
  width: Schema.NullOr(Schema.Finite),
  height: Schema.NullOr(Schema.Finite),
  dockedHeight: Schema.NullOr(Schema.Finite)
})

type Chosen = typeof Chosen.Type

const LastSize = Schema.Struct({
  width: Schema.NullOr(Schema.Finite),
  height: Schema.NullOr(Schema.Finite),
  dockedHeight: Schema.NullOr(Schema.Finite)
})

export const DragMode = Schema.Literals(["move", "n", "s", "e", "w"])

export type DragMode = typeof DragMode.Type

export const Frame = Schema.Struct({
  left: Schema.Finite,
  top: Schema.Finite,
  width: Schema.Finite,
  height: Schema.Finite,
  codeTop: Schema.Finite,
  minLeft: Schema.Finite,
  maxRight: Schema.Finite,
  viewTop: Schema.Finite,
  viewHeight: Schema.Finite,
  headHeight: Schema.Finite,
  documentHeight: Schema.Finite,
  minHeight: Schema.Finite,
  maxHeight: Schema.Finite,
  docked: Schema.Boolean,
  others: Schema.Array(Schema.Struct({ guid: Schema.String, left: Schema.Finite, offsetTop: Schema.Finite }))
})

export type Frame = typeof Frame.Type

const Drag = Schema.Struct({ guid: Schema.String, mode: DragMode, x: Schema.Finite, y: Schema.Finite, from: Frame })

const Box = Schema.Struct({
  width: Schema.Finite,
  natural: Schema.Finite,
  height: Schema.Finite,
  head: Schema.Finite,
  fixed: Schema.Finite,
  comments: Schema.Finite
})

const RectSchema = Schema.Struct({ left: Schema.Finite, top: Schema.Finite, width: Schema.Finite, height: Schema.Finite })

export const Measure = Schema.Struct({
  width: Schema.Finite,
  height: Schema.Finite,
  contentLeft: Schema.Finite,
  scrollTop: Schema.Finite,
  scrollHeight: Schema.Finite,
  lineHeight: Schema.Finite,
  charWidth: Schema.Finite,
  rows: Schema.Array(Schema.Struct({ top: Schema.Finite, bottom: Schema.Finite, right: Schema.Finite })),
  boxes: Schema.Record(Schema.String, Box),
  ranges: Schema.Record(Schema.String, Schema.Array(RectSchema))
})

export type Measure = typeof Measure.Type

const Menu = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

const Cursor = Schema.Struct({ line: Schema.Int, column: Schema.Int })

export const VscodeState = Schema.Struct({
  sidebar: Schema.Boolean,
  panel: Schema.Boolean,
  tabs: Schema.Array(Schema.String),
  active: Schema.NullOr(Schema.String),
  preview: Schema.NullOr(Schema.String),
  folded: Schema.Array(Schema.String),
  focus: Schema.NullOr(Schema.String),
  threads: Schema.Record(Schema.String, Schema.Boolean),
  replying: Schema.Array(Schema.String),
  chosen: Schema.Record(Schema.String, Chosen),
  lastSize: LastSize,
  drag: Schema.NullOr(Drag),
  front: Schema.NullOr(Schema.String),
  measure: Schema.NullOr(Measure),
  cursors: Schema.Record(Schema.String, Cursor),
  inline: Schema.Boolean,
  filter: Schema.String,
  foldedFiles: Schema.Array(Schema.Int),
  menu: Schema.NullOr(Menu),
  dismissed: Schema.Boolean,
  now: Schema.NullOr(Schema.String)
})

export type VscodeState = typeof VscodeState.Type

export const OVERVIEW_TAB = "overview"

export const fileTab = (index: number): string => `file-${index}`

export const criterionTab = (id: string): string => `criterion-${id}`

export const vscodeStart = (first: number | null): VscodeState => {
  const opened = first === null ? null : fileTab(first)

  return {
    sidebar: true,
    panel: true,
    tabs: opened === null ? [] : [opened],
    active: opened,
    preview: opened,
    folded: [],
    focus: null,
    threads: {},
    replying: [],
    chosen: {},
    lastSize: { width: null, height: null, dockedHeight: null },
    drag: null,
    front: null,
    measure: null,
    cursors: {},
    inline: false,
    filter: "",
    foldedFiles: [],
    menu: null,
    dismissed: false,
    now: null
  }
}

export const activeTab = (state: VscodeState): string | null => state.active

export const openTab = (state: VscodeState, tab: string, pinned: boolean): VscodeState => {
  if (state.tabs.includes(tab)) return { ...state, active: tab, preview: pinned && state.preview === tab ? null : state.preview }

  const replaced = pinned || state.preview === null ? -1 : state.tabs.indexOf(state.preview)

  if (replaced !== -1) return { ...state, tabs: state.tabs.with(replaced, tab), active: tab, preview: tab }

  const at = state.active === null ? state.tabs.length : state.tabs.indexOf(state.active) + 1

  return {
    ...state,
    tabs: [...state.tabs.slice(0, at), tab, ...state.tabs.slice(at)],
    active: tab,
    preview: pinned ? state.preview : tab
  }
}

export const closeTab = (state: VscodeState, tab: string): VscodeState => {
  const index = state.tabs.indexOf(tab)
  const tabs = state.tabs.filter((kept) => kept !== tab)
  const active = state.active === tab ? (tabs[Math.min(index, tabs.length - 1)] ?? null) : state.active

  return { ...state, tabs, active, preview: state.preview === tab ? null : state.preview }
}

export const pinTab = (state: VscodeState, tab: string): VscodeState => (state.preview === tab ? { ...state, preview: null } : state)

export const threadExpanded = (state: VscodeState, guid: string, open: boolean): boolean => state.threads[guid] ?? open

const NO_CHOICE: Chosen = { left: null, offsetTop: null, width: null, height: null, dockedHeight: null }

export const setThread = (state: VscodeState, guid: string, expanded: boolean): VscodeState => ({
  ...state,
  threads: { ...state.threads, [guid]: expanded },
  replying: expanded ? state.replying : state.replying.filter((kept) => kept !== guid)
})

export const setReplying = (state: VscodeState, guid: string, replying: boolean): VscodeState => ({
  ...state,
  replying: replying ? [...state.replying.filter((kept) => kept !== guid), guid] : state.replying.filter((kept) => kept !== guid)
})

export const chosenOf = (state: VscodeState, guid: string): Chosen => state.chosen[guid] ?? NO_CHOICE

export const grab = (state: VscodeState, guid: string, mode: DragMode, x: number, y: number, from: Frame): VscodeState => ({
  ...state,
  drag: { guid, mode, x, y, from },
  front: guid
})

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), high)

const moved = (from: Frame, dx: number, dy: number): Partial<Chosen> => {
  const top = clamp(from.top - from.viewTop + dy, 0, Math.max(0, from.viewHeight - from.headHeight)) + from.viewTop

  return { left: clamp(from.left + dx, from.minLeft, Math.max(from.minLeft, from.maxRight - from.width)), offsetTop: top - from.codeTop }
}

const widthTo = (from: Frame, width: number, west: boolean): number => {
  const room = west ? from.left + from.width - from.minLeft : from.maxRight - from.left

  return clamp(width, MIN_WIDTH, Math.max(MIN_WIDTH, Math.min(from.maxRight - from.minLeft, room)))
}

const heightTo = (from: Frame, height: number, north: boolean): number => {
  const room = north ? from.top + from.height : from.docked ? from.maxHeight : from.documentHeight - GAP - from.top

  return clamp(height, from.minHeight, Math.max(from.minHeight, Math.min(from.maxHeight, room)))
}

const resized = (mode: Exclude<DragMode, "move">, from: Frame, dx: number, dy: number): Partial<Chosen> => {
  if (from.docked) return mode === "s" ? { dockedHeight: heightTo(from, from.height + dy, false) } : {}

  const fixed = { left: from.left }
  const placed = { left: from.left, offsetTop: from.top - from.codeTop }

  if (mode === "e") return { ...fixed, width: widthTo(from, from.width + dx, false) }

  if (mode === "s") return { ...placed, height: heightTo(from, from.height + dy, false) }

  if (mode === "w") {
    const width = widthTo(from, from.width - dx, true)

    return { ...fixed, width, left: from.left + from.width - width }
  }

  const height = heightTo(from, from.height - dy, true)

  return { ...placed, height, offsetTop: Math.max(0, from.top + from.height - height) - from.codeTop }
}

export const dragTo = (state: VscodeState, x: number, y: number): VscodeState => {
  const { drag } = state

  if (drag === null) return state

  const dx = x - drag.x
  const dy = y - drag.y
  const change = drag.mode === "move" ? moved(drag.from, dx, dy) : resized(drag.mode, drag.from, dx, dy)

  const settled = Object.fromEntries(
    drag.from.others
      .filter((other) => state.chosen[other.guid]?.offsetTop === undefined || state.chosen[other.guid]?.offsetTop === null)
      .map((other) => [other.guid, { ...chosenOf(state, other.guid), left: other.left, offsetTop: other.offsetTop }])
  )

  return { ...state, chosen: { ...state.chosen, ...settled, [drag.guid]: { ...chosenOf(state, drag.guid), ...change } } }
}

const lastSizeAfter = (state: VscodeState, guid: string, mode: DragMode, docked: boolean): VscodeState["lastSize"] => {
  const chosen = chosenOf(state, guid)

  if (mode === "e" || mode === "w") return { ...state.lastSize, width: chosen.width }

  if (mode === "move") return state.lastSize

  return docked ? { ...state.lastSize, dockedHeight: chosen.dockedHeight } : { ...state.lastSize, height: chosen.height }
}

const shownKeep = (state: VscodeState): VscodeState["chosen"] =>
  Object.fromEntries(Object.keys(state.measure?.boxes ?? {}).map((guid) => [guid, chosenOf(state, guid)]))

export const drop = (state: VscodeState): VscodeState =>
  state.drag === null
    ? state
    : {
        ...state,
        drag: null,
        chosen: state.drag.mode === "move" ? state.chosen : { ...shownKeep(state), ...state.chosen },
        lastSize: lastSizeAfter(state, state.drag.guid, state.drag.mode, state.drag.from.docked)
      }

export const sizeOf = (state: VscodeState, guid: string): Chosen => state.chosen[guid] ?? { ...NO_CHOICE, ...state.lastSize }

export const nudge = (state: VscodeState, guid: string, x: number, y: number, from: Frame): VscodeState => ({
  ...state,
  chosen: { ...state.chosen, [guid]: { ...chosenOf(state, guid), ...moved(from, x, y) } },
  front: guid
})

export const resetPlace = (state: VscodeState, guid: string, docked: boolean): VscodeState => {
  const chosen = chosenOf(state, guid)

  return docked
    ? {
        ...state,
        chosen: { ...state.chosen, [guid]: { ...chosen, dockedHeight: null } },
        lastSize: { ...state.lastSize, dockedHeight: null }
      }
    : {
        ...state,
        chosen: { ...state.chosen, [guid]: { ...NO_CHOICE, dockedHeight: chosen.dockedHeight } },
        lastSize: { ...state.lastSize, width: null, height: null }
      }
}

export const toggleFolded = (state: VscodeState, key: string): VscodeState => ({ ...state, folded: toggled(state.folded, key) })
