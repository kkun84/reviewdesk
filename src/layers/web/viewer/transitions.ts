import { stateOf, type ReviewRun } from "../../../core/review-run.ts"
import { filesWithFindings } from "../../../core/run-view.ts"
import { GITHUB_TABS, type GithubTab } from "./github/state.ts"
import { githubRows } from "./github/tree.ts"
import { parseOnce } from "./parse-once.ts"
import type { Skin } from "./skin.ts"
import { toggled, treeMove, type TreeMove } from "./tree-nav.ts"
import { isLoaded, withGithub, withVscode, type Model } from "./viewer-model.ts"
import { fileTab, openTab, setThread, threadExpanded, toggleFolded } from "./vscode/state.ts"
import { RUN_KEY, vscodeRows } from "./vscode/tree.ts"

const FILE_KEY = "file-"

export const fileIndexOf = (key: string): number | undefined => (key.startsWith(FILE_KEY) ? Number(key.slice(FILE_KEY.length)) : undefined)

export const runOf = (model: Model): ReviewRun | undefined => {
  const parsed = isLoaded(model) ? parseOnce(model.text) : undefined

  return parsed?.ok === true ? parsed.run : undefined
}

export const activateGithubFile = (page: Model, index: number): Model =>
  withGithub((state) => ({
    ...state,
    tab: "files",
    current: index,
    focus: `${FILE_KEY}${index}`,
    collapsed: state.collapsed.filter((kept) => kept !== index)
  }))(page)

export const activateVscodeFile = (page: Model, index: number, pinned: boolean): Model =>
  withVscode((state) => ({ ...openTab(state, fileTab(index), pinned), focus: `${FILE_KEY}${index}` }))(page)

export const toggleTreeFolder = (skin: Skin, page: Model, key: string): Model =>
  skin === "github"
    ? withGithub((state) => ({ ...state, folded: toggled(state.folded, key), focus: key }))(page)
    : withVscode((state) => ({ ...toggleFolded(state, key), focus: key }))(page)

export const setTreeFocus = (skin: Skin, page: Model, key: string): Model =>
  skin === "github" ? withGithub((state) => ({ ...state, focus: key }))(page) : withVscode((state) => ({ ...state, focus: key }))(page)

export const treeMoveOf = (skin: Skin, page: Model, current: string, key: string): TreeMove | undefined => {
  const run = runOf(page)

  if (run === undefined || !isLoaded(page) || skin === "swarm") return undefined

  return treeMove(skin === "github" ? githubRows(run, page.github) : vscodeRows(run, page.vscode), current, key)
}

export const threadShown = (model: Model, guid: string): boolean => {
  const finding = runOf(model)?.findings.find((item) => item.guid === guid)

  return isLoaded(model) && threadExpanded(model.vscode, guid, finding !== undefined && stateOf(finding) === "open")
}

export const nextTab = (current: GithubTab, key: string): GithubTab => {
  const at = GITHUB_TABS.indexOf(current)
  const last = GITHUB_TABS.length - 1

  const targets = new Map([
    ["ArrowLeft", at === 0 ? last : at - 1],
    ["ArrowRight", at === last ? 0 : at + 1],
    ["Home", 0],
    ["End", last]
  ])

  return GITHUB_TABS[targets.get(key) ?? at] ?? current
}

export const closeMenu = withVscode((state) => ({ ...state, menu: null }))

export const menuOpen = (model: Model): boolean => isLoaded(model) && model.vscode.menu !== null

export const withThread = (guid: string, expanded: boolean) =>
  withVscode((state) => ({ ...setThread(state, guid, expanded), front: expanded ? guid : state.front }))

export const fileIndices = (model: Model): ReadonlyArray<number> => {
  const run = runOf(model)

  return run === undefined ? [] : filesWithFindings(run).map((_, index) => index)
}

export const folderKeys = (model: Model): ReadonlyArray<string> => {
  const run = runOf(model)

  return run === undefined || !isLoaded(model)
    ? []
    : [RUN_KEY, ...vscodeRows(run, { ...model.vscode, folded: [] }).flatMap((row) => (row.folder && row.key !== RUN_KEY ? [row.key] : []))]
}
