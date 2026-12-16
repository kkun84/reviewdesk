import { Schema } from "effect"
import { expand, type ExpandDirection, type Reveal } from "../hunks.ts"
import { toggled } from "../tree-nav.ts"

export const GithubTab = Schema.Literals(["conversation", "checks", "files"])

export type GithubTab = typeof GithubTab.Type

export const GITHUB_TABS: ReadonlyArray<GithubTab> = ["conversation", "checks", "files"]

const RevealSchema = Schema.Struct({ top: Schema.Finite, bottom: Schema.Finite })

export const GithubState = Schema.Struct({
  tab: GithubTab,
  tree: Schema.Boolean,
  filter: Schema.String,
  folded: Schema.Array(Schema.String),
  focus: Schema.NullOr(Schema.String),
  current: Schema.NullOr(Schema.Int),
  viewed: Schema.Array(Schema.Int),
  collapsed: Schema.Array(Schema.Int),
  reveals: Schema.Record(Schema.String, RevealSchema),
  shown: Schema.Array(Schema.String),
  replying: Schema.Array(Schema.String)
})

export type GithubState = typeof GithubState.Type

export const githubStart = (current: number | null): GithubState => ({
  tab: "files",
  tree: true,
  filter: "",
  folded: [],
  focus: null,
  current,
  viewed: [],
  collapsed: [],
  reveals: {},
  shown: [],
  replying: []
})

export const ExpandDirectionSchema = Schema.Literals(["up", "down", "all"])

export const gapKey = (file: number, gap: number): string => `${file}:${gap}`

export const revealOf =
  (state: GithubState, file: number) =>
  (gap: number): Reveal =>
    state.reveals[gapKey(file, gap)] ?? { top: 0, bottom: 0 }

export const expandGap = (state: GithubState, key: string, direction: ExpandDirection, hidden: number): GithubState => ({
  ...state,
  reveals: { ...state.reveals, [key]: expand(state.reveals[key] ?? { top: 0, bottom: 0 }, direction, hidden) }
})

const toggledIndex = (indices: ReadonlyArray<number>, index: number): ReadonlyArray<number> =>
  indices.includes(index) ? indices.filter((kept) => kept !== index) : [...indices, index]

export const toggleViewed = (state: GithubState, index: number): GithubState => {
  const viewed = !state.viewed.includes(index)

  return {
    ...state,
    viewed: toggledIndex(state.viewed, index),
    collapsed: viewed ? [...state.collapsed.filter((kept) => kept !== index), index] : state.collapsed.filter((kept) => kept !== index)
  }
}

export const toggleCollapsed = (state: GithubState, index: number): GithubState => ({
  ...state,
  collapsed: toggledIndex(state.collapsed, index)
})

export const toggleShown = (state: GithubState, guid: string): GithubState => ({ ...state, shown: toggled(state.shown, guid) })

export const openReply = (state: GithubState, guid: string): GithubState =>
  state.replying.includes(guid) ? state : { ...state, replying: [...state.replying, guid] }

export const closeReply = (state: GithubState, guid: string): GithubState => ({
  ...state,
  replying: state.replying.filter((kept) => kept !== guid)
})
