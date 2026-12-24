const changeTypes = ["Added", "Changed", "Deprecated", "Removed", "Fixed", "Security"] as const

type ChangeType = (typeof changeTypes)[number]

interface ChangeGroup {
  readonly type: ChangeType
  readonly entries: ReadonlyArray<string>
}

interface Changelog {
  readonly problems: ReadonlyArray<string>
  readonly unreleased: ReadonlyArray<ChangeGroup>
}

const typeLabels: Readonly<Record<ChangeType, string>> = {
  Added: "追加",
  Changed: "変更",
  Deprecated: "非推奨",
  Removed: "削除",
  Fixed: "修正",
  Security: "セキュリティ"
}

const isChangeType = (value: string): value is ChangeType => changeTypes.some((type) => type === value)

const releaseHeading = /^## \[\d+\.\d+\.\d+\] - \d{4}-\d{2}-\d{2}$/u
const japanese = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u
const changeLink = String.raw`\[[^\]]+\]\(https://github\.com/[\w.-]+/[\w.-]+/(?:pull/\d+|commit/[0-9a-f]+)\)`
const changeLinksAtEnd = new RegExp(String.raw`\(${changeLink}(?:、${changeLink})*\)$`, "u")
const linkDefinition = /^\[[^\]]+\]: https:\/\/\S+$/u

interface State {
  readonly problems: Array<string>
  readonly groups: Array<{ readonly type: ChangeType; readonly entries: Array<string> }>
  section: "intro" | "unreleased" | "release"
  sections: number
}

const readSection = (state: State, line: string, at: string): void => {
  state.sections += 1

  if (line === "## [Unreleased]") {
    if (state.sections !== 1) state.problems.push(`${at}: 「## [Unreleased]」は最初の節にだけ置きます`)
    state.section = "unreleased"

    return
  }

  if (state.sections === 1) state.problems.push(`${at}: 最初の節は「## [Unreleased]」にします`)

  if (!releaseHeading.test(line)) state.problems.push(`${at}: リリースの節は「## [x.y.z] - YYYY-MM-DD」の形にします: ${line}`)
  state.section = "release"
}

const readType = (state: State, name: string, at: string): void => {
  if (!isChangeType(name)) {
    state.problems.push(`${at}: 変更の種類はAdded、Changed、Deprecated、Removed、Fixed、Securityのどれかにします: ${name}`)

    return
  }

  if (state.section !== "unreleased") return
  const last = state.groups.at(-1)

  if (last !== undefined && changeTypes.indexOf(last.type) >= changeTypes.indexOf(name)) {
    state.problems.push(`${at}: 種類はAdded、Changed、Deprecated、Removed、Fixed、Securityの順に1回ずつ並べます: ${name}`)
  }

  state.groups.push({ type: name, entries: [] })
}

const readEntry = (state: State, entry: string, at: string): void => {
  if (entry.trim() === "") state.problems.push(`${at}: 空の項目があります`)

  if (state.section !== "unreleased") return

  if (entry.trim() !== "" && !japanese.test(entry)) state.problems.push(`${at}: 項目は、利用者が読む日本語で書きます: ${entry}`)
  const group = state.groups.at(-1)

  if (group === undefined) {
    state.problems.push(`${at}: 項目は「### Added」などの種類の見出しの下に書きます`)

    return
  }

  group.entries.push(entry)
}

const readLine = (state: State, line: string, at: string): void => {
  if (line.startsWith("## ")) readSection(state, line, at)
  else if (line.startsWith("### ")) readType(state, line.slice(4), at)
  else if (line.startsWith("- ")) readEntry(state, line.slice(2), at)
  else if (line !== "" && !linkDefinition.test(line) && state.section !== "intro") {
    state.problems.push(`${at}: 節の中は、種類の見出しと「- 」で始まる1行の項目だけにします: ${line}`)
  }
}

export const parseChangelog = (text: string): Changelog => {
  const [title, ...lines] = text.replaceAll("\r\n", "\n").split("\n")
  const state: State = { problems: [], groups: [], section: "intro", sections: 0 }

  if (title !== "# Changelog") state.problems.push("1行目は「# Changelog」にします")

  for (const [index, line] of lines.entries()) readLine(state, line, `${index + 2}行目`)

  if (state.sections === 0) state.problems.push("「## [Unreleased]」の節がありません")

  for (const group of state.groups) {
    if (group.entries.length === 0) state.problems.push(`「### ${group.type}」に項目がありません`)
  }

  return { problems: state.problems, unreleased: state.groups }
}

export const newChanges = (current: ReadonlyArray<ChangeGroup>, previous: ReadonlyArray<ChangeGroup>): ReadonlyArray<ChangeGroup> =>
  current.flatMap((group) => {
    const known = new Set(previous.find((old) => old.type === group.type)?.entries)
    const entries = group.entries.filter((entry) => !known.has(entry))

    return entries.length === 0 ? [] : [{ type: group.type, entries }]
  })

export const unlinkedEntries = (groups: ReadonlyArray<ChangeGroup>): ReadonlyArray<string> =>
  groups.flatMap(({ entries }) => entries.filter((entry) => !changeLinksAtEnd.test(entry)))

export const formatNotes = (changes: ReadonlyArray<ChangeGroup>): string => {
  if (changes.length === 0) {
    return "## 変更点\n\nこのプレリリースには、CHANGELOG.mdに載る変更はありません。依存関係の更新や、開発のための変更だけです。\n"
  }

  const groups = changes.map(({ type, entries }) => [`### ${typeLabels[type]}`, "", ...entries.map((entry) => `- ${entry}`)].join("\n"))

  return ["## 変更点", "", groups.join("\n\n"), ""].join("\n")
}
