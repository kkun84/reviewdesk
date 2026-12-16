import { Schema } from "effect"
import { toggled } from "../tree-nav.ts"
import { GAP, MIN_WIDTH } from "./placement.ts"

const Group = Schema.Struct({
  tabs: Schema.Array(Schema.String),
  active: Schema.NullOr(Schema.String),
  preview: Schema.NullOr(Schema.String)
})

type Group = typeof Group.Type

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

export const MenuKind = Schema.Literals(["run", "accounts", "manage", "file", "edit", "selection", "view", "go"])

export type MenuKind = typeof MenuKind.Type

const Menu = Schema.Struct({ kind: MenuKind, x: Schema.Finite, y: Schema.Finite })

export const QuickMode = Schema.Literals(["line", "file"])

const Quick = Schema.Struct({ mode: QuickMode, text: Schema.String, at: Schema.Int })

export const PanelTab = Schema.Literals(["problems", "output", "debug", "terminal", "ports", "comments"])

export type PanelTab = typeof PanelTab.Type

export const PANEL_TABS: ReadonlyArray<PanelTab> = ["problems", "output", "debug", "terminal", "ports", "comments"]

const Cursor = Schema.Struct({ line: Schema.Int, column: Schema.Int })

export const VscodeState = Schema.Struct({
  sidebar: Schema.Boolean,
  panel: Schema.Boolean,
  panelTab: PanelTab,
  groups: Schema.Array(Group),
  group: Schema.Int,
  folded: Schema.Array(Schema.String),
  focus: Schema.NullOr(Schema.String),
  threads: Schema.Record(Schema.String, Schema.Boolean),
  replying: Schema.Array(Schema.String),
  chosen: Schema.Record(Schema.String, Chosen),
  lastSize: LastSize,
  drag: Schema.NullOr(Drag),
  front: Schema.NullOr(Schema.String),
  measures: Schema.Record(Schema.String, Measure),
  cursors: Schema.Record(Schema.String, Cursor),
  inline: Schema.Boolean,
  filter: Schema.String,
  foldedFiles: Schema.Array(Schema.Int),
  menu: Schema.NullOr(Menu),
  settings: Schema.Boolean,
  quick: Schema.NullOr(Quick),
  dismissed: Schema.Boolean,
  back: Schema.Array(Schema.String),
  forward: Schema.Array(Schema.String),
  now: Schema.NullOr(Schema.String)
})

export type VscodeState = typeof VscodeState.Type

export const OVERVIEW_TAB = "overview"

export const fileTab = (index: number): string => `file-${index}`

export const criterionTab = (id: string): string => `criterion-${id}`

const EMPTY_GROUP: Group = { tabs: [], active: null, preview: null }

export const vscodeStart = (first: number | null): VscodeState => {
  const opened = first === null ? null : fileTab(first)

  return {
    sidebar: true,
    panel: true,
    panelTab: "comments",
    groups: [{ tabs: opened === null ? [] : [opened], active: opened, preview: opened }],
    group: 0,
    folded: [],
    focus: null,
    threads: {},
    replying: [],
    chosen: {},
    lastSize: { width: null, height: null, dockedHeight: null },
    drag: null,
    front: null,
    measures: {},
    cursors: {},
    inline: false,
    filter: "",
    foldedFiles: [],
    menu: null,
    settings: false,
    quick: null,
    dismissed: false,
    back: [],
    forward: [],
    now: null
  }
}

const activeGroup = (state: VscodeState): Group => state.groups[state.group] ?? EMPTY_GROUP

export const activeTab = (state: VscodeState): string | null => activeGroup(state).active

const location = (state: VscodeState): string | undefined => {
  const tab = activeTab(state)

  return tab === null ? undefined : `${state.group}:${tab}`
}

const remember = (before: VscodeState, after: VscodeState): VscodeState => {
  const from = location(before)

  return from === undefined || from === location(after) ? after : { ...after, back: [...before.back, from].slice(-50), forward: [] }
}

const withGroup = (state: VscodeState, at: number, change: (group: Group) => Group): VscodeState => ({
  ...state,
  groups: state.groups.map((group, index) => (index === at ? change(group) : group))
})

const openIn = (group: Group, tab: string, pinned: boolean): Group => {
  if (group.tabs.includes(tab)) return { ...group, active: tab, preview: pinned && group.preview === tab ? null : group.preview }

  const replaced = pinned || group.preview === null ? -1 : group.tabs.indexOf(group.preview)

  if (replaced !== -1) return { tabs: group.tabs.with(replaced, tab), active: tab, preview: tab }

  const at = group.active === null ? group.tabs.length : group.tabs.indexOf(group.active) + 1

  return { tabs: [...group.tabs.slice(0, at), tab, ...group.tabs.slice(at)], active: tab, preview: pinned ? group.preview : tab }
}

export const openTab = (state: VscodeState, tab: string, pinned: boolean): VscodeState =>
  remember(
    state,
    withGroup(state, state.group, (group) => openIn(group, tab, pinned))
  )

export const openBeside = (state: VscodeState, tab: string): VscodeState => {
  const beside = state.group === 0 ? 1 : 0
  const groups = state.groups.length > beside ? state.groups : [...state.groups, EMPTY_GROUP]

  return remember(
    state,
    withGroup({ ...state, groups, group: beside }, beside, (group) => openIn(group, tab, true))
  )
}

export const splitEditor = (state: VscodeState): VscodeState => {
  const tab = activeTab(state)

  return tab === null || state.groups.length > 1 ? state : openBeside(state, tab)
}

export const selectTab = (state: VscodeState, group: number, tab: string): VscodeState =>
  remember(
    state,
    withGroup({ ...state, group }, group, (current) => ({ ...current, active: tab }))
  )

export const closeTab = (state: VscodeState, at: number, tab: string): VscodeState => {
  const closed = withGroup(state, at, (group) => {
    const index = group.tabs.indexOf(tab)
    const tabs = group.tabs.filter((kept) => kept !== tab)
    const active = group.active === tab ? (tabs[Math.min(index, tabs.length - 1)] ?? null) : group.active

    return { tabs, active, preview: group.preview === tab ? null : group.preview }
  })

  if (closed.groups.length < 2 || (closed.groups[at]?.tabs.length ?? 0) > 0) return closed

  return { ...closed, groups: closed.groups.filter((_, index) => index !== at), group: 0 }
}

export const pinTab = (state: VscodeState, at: number, tab: string): VscodeState =>
  withGroup(state, at, (group) => (group.preview === tab ? { ...group, preview: null } : group))

export const navigate = (state: VscodeState, direction: "back" | "forward"): VscodeState => {
  const stack = direction === "back" ? state.back : state.forward
  const target = stack.at(-1)
  const here = location(state)

  if (target === undefined) return state

  const [group, tab] = [Number(target.slice(0, target.indexOf(":"))), target.slice(target.indexOf(":") + 1)]

  const moved = withGroup(
    { ...state, group: Math.min(group, state.groups.length - 1) },
    Math.min(group, state.groups.length - 1),
    (current) => openIn(current, tab, true)
  )

  const rest = stack.slice(0, -1)
  const other = here === undefined ? [] : [here]

  return direction === "back"
    ? { ...moved, back: rest, forward: [...state.forward, ...other] }
    : { ...moved, forward: rest, back: [...state.back, ...other] }
}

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
  Object.fromEntries(
    Object.values(state.measures).flatMap((measure) => Object.keys(measure.boxes).map((guid) => [guid, chosenOf(state, guid)]))
  )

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
