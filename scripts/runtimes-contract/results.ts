import { Array as Arr, Predicate, Schema } from "effect"
import { ROOT, type ContractCase, type ExpectedStep, type Files } from "./cases.ts"

export type Reference = typeof import("../runtimes-reference.ts")

interface Mutation {
  readonly path: string
  readonly text: string
  readonly lacksRequired: boolean
}

type Path = ReadonlyArray<string | number>

const lineNumbers = (prefix: string, count: number): string => Array.from({ length: count }, (_, at) => `${prefix}${at}`).join("\n")

const numbered = (texts: ReadonlyArray<string>): Files =>
  Object.fromEntries(texts.map((text, index) => [`r/${index}.reviewdesk.sarif`, text]))

type Json = Schema.Json

type Removable = Json | undefined

const parsed = Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Json))

const isList = (json: Removable): json is ReadonlyArray<Json> => Array.isArray(json)

const isFields = (json: Removable): json is Schema.JsonObject => Predicate.isObject(json)

const fieldsOf = (json: Removable): Schema.JsonObject => (isFields(json) ? json : {})

const nodesOf = (json: Json, path: Path = []): ReadonlyArray<readonly [Path, Json]> => {
  const children = isList(json) ? [...json.entries()] : Object.entries(fieldsOf(json))

  return [[path, json], ...children.flatMap(([key, item]) => nodesOf(item, [...path, key]))]
}

const patternOf = (path: Path): string => path.map((key) => (Predicate.isNumber(key) ? "*" : key)).join("/")

const REMOVED_AND_WRONG_TYPE = 2

const replacementsFor = (value: Json): ReadonlyArray<Removable> => {
  if (Predicate.isString(value)) return [undefined, 1, "", "../%zz", `${value}x`]

  if (Predicate.isNumber(value)) return [undefined, "1", 0, 9999]

  if (isList(value)) return [undefined, {}, [], [...value, ...value.slice(0, 1)]]

  return isFields(value) ? [undefined, []] : [undefined, "true", value !== true]
}

const replaced = (json: Removable, path: Path, replacement: Removable): Removable => {
  const [key, ...rest] = path

  if (key === undefined) return replacement

  if (isList(json)) {
    const items = key === json.length ? [...json, undefined] : json

    return items.map((item, at) => (at === key ? replaced(item, rest, replacement) : item)).filter((item) => item !== undefined)
  }

  const fields = fieldsOf(json)
  const changed = new Map<string, Removable>(Object.entries(fields)).set(String(key), replaced(fields[key], rest, replacement))

  return Object.fromEntries([...changed].flatMap(([name, item]) => (item === undefined ? [] : [[name, item]])))
}

export const mutationsOf = (texts: ReadonlyArray<string>): ReadonlyArray<Mutation> => {
  const nodes = texts.flatMap((text) => {
    const json = parsed(text)

    return nodesOf(json)
      .filter(([path]) => path.length > 0)
      .map(([path, value]) => ({ json, path, value, pattern: patternOf(path) }))
  })

  return Arr.dedupeWith(nodes, (left, right) => left.pattern === right.pattern).flatMap(({ json, path, value, pattern }) =>
    replacementsFor(value).map((replacement, at) => ({
      path: path.join("/"),
      text: JSON.stringify(replaced(json, path, replacement)),
      lacksRequired: at < REMOVED_AND_WRONG_TYPE && REQUIRED.has(pattern)
    }))
  )
}

const REQUIRED: ReadonlySet<string> = new Set([
  "version",
  "properties",
  "properties/reviewRun",
  "properties/reviewRun/formatVersion",
  "runs",
  "runs/*",
  "runs/*/artifacts",
  "runs/*/artifacts/*/contents/text",
  "runs/*/artifacts/*/location",
  "runs/*/artifacts/*/location/uri",
  "runs/*/artifacts/*/location/uriBaseId",
  "runs/*/artifacts/*/properties/reviewRun/previous",
  "runs/*/artifacts/*/properties/reviewRun/previous/index",
  "runs/*/artifacts/*/properties/reviewRun/previous/uri",
  "runs/*/artifacts/*/properties/reviewRun/previous/uriBaseId",
  "runs/*/automationDetails",
  "runs/*/automationDetails/guid",
  "runs/*/columnKind",
  "runs/*/invocations",
  "runs/*/invocations/*",
  "runs/*/invocations/*/endTimeUtc",
  "runs/*/invocations/*/executionSuccessful",
  "runs/*/invocations/*/startTimeUtc",
  "runs/*/invocations/*/toolExecutionNotifications/*/associatedRule",
  "runs/*/invocations/*/toolExecutionNotifications/*/associatedRule/id",
  "runs/*/originalUriBaseIds/AFTER",
  "runs/*/originalUriBaseIds/AFTER/description/text",
  "runs/*/originalUriBaseIds/BEFORE/description/text",
  "runs/*/originalUriBaseIds/CRITERIA/uri",
  "runs/*/properties",
  "runs/*/properties/reviewRun",
  "runs/*/properties/reviewRun/baseRevision",
  "runs/*/properties/reviewRun/baseRevision/repositoryUri",
  "runs/*/properties/reviewRun/baseRevision/revisionId",
  "runs/*/results",
  "runs/*/results/*/fixes/*/artifactChanges",
  "runs/*/results/*/fixes/*/artifactChanges/*/artifactLocation",
  "runs/*/results/*/fixes/*/artifactChanges/*/artifactLocation/uri",
  "runs/*/results/*/fixes/*/artifactChanges/*/artifactLocation/uriBaseId",
  "runs/*/results/*/fixes/*/artifactChanges/*/replacements",
  "runs/*/results/*/fixes/*/artifactChanges/*/replacements/*/deletedRegion",
  "runs/*/results/*/fixes/*/artifactChanges/*/replacements/*/deletedRegion/startLine",
  "runs/*/results/*/fixes/*/artifactChanges/*/replacements/*/insertedContent/text",
  "runs/*/results/*/fixes/*/description/text",
  "runs/*/results/*/guid",
  "runs/*/results/*/level",
  "runs/*/results/*/locations",
  "runs/*/results/*/locations/*",
  "runs/*/results/*/locations/*/physicalLocation",
  "runs/*/results/*/locations/*/physicalLocation/artifactLocation",
  "runs/*/results/*/locations/*/physicalLocation/artifactLocation/index",
  "runs/*/results/*/locations/*/physicalLocation/artifactLocation/uri",
  "runs/*/results/*/locations/*/physicalLocation/artifactLocation/uriBaseId",
  "runs/*/results/*/locations/*/physicalLocation/region",
  "runs/*/results/*/locations/*/physicalLocation/region/startLine",
  "runs/*/results/*/message",
  "runs/*/results/*/message/text",
  "runs/*/results/*/properties/reviewRun/replies/*/author",
  "runs/*/results/*/properties/reviewRun/replies/*/author/kind",
  "runs/*/results/*/properties/reviewRun/replies/*/author/name",
  "runs/*/results/*/properties/reviewRun/replies/*/id",
  "runs/*/results/*/properties/reviewRun/replies/*/message",
  "runs/*/results/*/properties/reviewRun/replies/*/message/text",
  "runs/*/results/*/properties/reviewRun/replies/*/timeUtc",
  "runs/*/results/*/ruleId",
  "runs/*/results/*/suppressions",
  "runs/*/results/*/suppressions/*/justification",
  "runs/*/tool",
  "runs/*/tool/driver",
  "runs/*/tool/driver/name",
  "runs/*/tool/driver/rules",
  "runs/*/tool/driver/rules/*/fullDescription/text",
  "runs/*/tool/driver/rules/*/id",
  "runs/*/tool/driver/rules/*/shortDescription/text",
  "runs/*/versionControlProvenance",
  "runs/*/versionControlProvenance/*",
  "runs/*/versionControlProvenance/*/repositoryUri",
  "runs/*/versionControlProvenance/*/revisionId"
])

export const REQUIRED_ITEMS = REQUIRED.size

type Edits = Readonly<Record<string, Removable>>

const keysOf = (text: string): Path => text.split("/").map((key) => (/^\d+$/u.test(key) ? Number(key) : key))

const withEdits = (text: string, edits: Edits): string =>
  JSON.stringify(Object.entries(edits).reduce<Removable>((json, [path, value]) => replaced(json, keysOf(path), value), parsed(text)))

const edited = (text: string, edits: Edits): string =>
  withEdits(text, Object.fromEntries(Object.entries(edits).map(([path, value]) => [`runs/0/${path}`, value])))

const PHYSICAL = "results/0/locations/0/physicalLocation"

const FIX = "results/0/fixes/0/artifactChanges/0"

const REPLIES_PATH = "results/0/properties/reviewRun/replies"

const VERSIONS = `${REPLIES_PATH}/1/versions`

const version = (timeUtc: string, text: string) => ({ timeUtc, message: { text } })

const FIRST_VERSION = version("2026-12-12T01:00:00.000Z", "前の理由")

const LAST_TEXT = "仕様どおり。"

const APPENDED = 7

const listed = (uri: string, uriBaseId: string, roles: ReadonlyArray<string>, text?: string) => ({
  location: { uri, uriBaseId },
  roles,
  ...(text === undefined ? {} : { contents: { text } })
})

const PREVIOUS = "properties/reviewRun/previous"

const NOTICES = "invocations/0/toolExecutionNotifications"

const EDITED: Readonly<Record<keyof Reference["fullResults"], ReadonlyArray<readonly [exitCode: 0 | 1, edits: Edits]>>> = {
  revisions: [
    [1, { "originalUriBaseIds/BEFORE/uri": "before/" }],
    [1, { "originalUriBaseIds/AFTER/uri": "after/" }],
    [1, { "originalUriBaseIds/AFTER/uri": "../after/" }],
    [1, { "artifacts/5/roles": ["analysisTarget"] }],
    [1, { "artifacts/6/roles": ["analysisTarget"] }],
    [1, { "artifacts/6/roles": ["analysisTarget", "renamed"], "artifacts/6/properties": undefined }],
    [1, { "artifacts/2/properties": undefined }],
    [1, { [`artifacts/2/${PREVIOUS}/uri`]: "../old.ts" }],
    [1, { [`artifacts/2/${PREVIOUS}/index`]: 5 }],
    [1, { [`artifacts/2/${PREVIOUS}/index`]: undefined }],
    [1, { "artifacts/3/contents": undefined }],
    [1, { "versionControlProvenance/0/repositoryUri": "相対" }],
    [1, { "originalUriBaseIds/BEFORE/description": { text: "stash@{0}" } }],
    [0, { "originalUriBaseIds/BEFORE/description": { text: "{0}の{{変更}}と{x}", arguments: ["main"] } }],
    [0, { "artifacts/6/roles": ["added", "analysisTarget"], "artifacts/6/properties": undefined }],
    [1, { [`${PHYSICAL}/artifactLocation`]: { uri: "src/app/main.c", uriBaseId: "BEFORE", index: 4 } }],
    [1, { [`${PHYSICAL}/artifactLocation`]: { uri: "src/clean.c", uriBaseId: "BEFORE", index: 5 } }],
    [1, { [`artifacts/1/${PREVIOUS}/index`]: 1 }],
    [1, { [`artifacts/1/${PREVIOUS}/uri`]: "src/other.c" }],
    [1, { [`artifacts/6/${PREVIOUS}/index`]: 3 }],
    [0, { [`artifacts/6/${PREVIOUS}`]: { uri: "old/src/lib/a%20b.ts", uriBaseId: "BEFORE", index: 3 } }],
    [1, { [`artifacts/${APPENDED}`]: listed("src/app/main.c", "AFTER", ["analysisTarget", "added"]) }],
    [1, { [`artifacts/${APPENDED}`]: listed("src/app/main.c", "BEFORE", [], "x") }],
    [1, { [`artifacts/${APPENDED}`]: listed("src/clean.c", "BEFORE", ["analysisTarget", "deleted"]) }],
    [0, { [`artifacts/${APPENDED}`]: listed("old/src/lib/a%20b.ts", "BEFORE", ["analysisTarget", "deleted"]) }],
    [0, { [`artifacts/${APPENDED}`]: listed("src/new.c", "AFTER", ["analysisTarget", "added"], "x") }],
    [1, { "artifacts/1/roles": ["analysisTarget", "added", "modified"] }],
    [0, { [`artifacts/${APPENDED}`]: listed("deleted%20src/clean.c", "AFTER", ["analysisTarget", "added"]) }],
    [0, { [`artifacts/${APPENDED}`]: listed("contents%20old/src/lib/a%20b.ts", "AFTER", ["analysisTarget", "added"]) }],
    [1, { "artifacts/1/roles": ["modified"] }],
    [1, { "artifacts/6/roles": ["added"] }],
    [1, { "artifacts/6/roles": ["added"], "artifacts/1/properties": undefined }],
    [1, { "artifacts/1/roles": ["modified"], "automationDetails/guid": "x", "results/0/guid": "x" }]
  ],
  folders: [
    [1, { versionControlProvenance: [{ repositoryUri: "https://example.com/a", revisionId: "1" }] }],
    [1, { properties: { reviewRun: { baseRevision: { repositoryUri: "https://example.com/a", revisionId: "1" } } } }],
    [0, { "originalUriBaseIds/AFTER/uri": "./" }]
  ],
  paths: [
    [1, { "artifacts/1/location/uri": "../main.c" }],
    [1, { "artifacts/3/location/uri": "/src" }],
    [1, { "artifacts/2/location/uri": "src/%FF.c" }],
    [1, { [`${PHYSICAL}/artifactLocation/index`]: 3, [`${PHYSICAL}/artifactLocation/uri`]: "src" }],
    [1, { [`${PHYSICAL}/region`]: { startLine: 2, endLine: 9 } }],
    [1, { [`${PHYSICAL}/region`]: { startLine: 1, endColumn: 999 } }],
    [1, { [`${FIX}/artifactLocation`]: { uri: "none.c", uriBaseId: "%SRCROOT%" } }],
    [1, { [`${FIX}/replacements/0/deletedRegion`]: { startLine: 9 } }],
    [0, { [`${FIX}/artifactLocation/index`]: undefined }],
    [0, { [`${FIX}/replacements/0/insertedContent/text`]: "a\rb" }],
    [0, { [`${FIX}/replacements/0/deletedRegion`]: { startLine: 1, startColumn: 2 } }],
    [0, { [`${FIX}/artifactLocation`]: { uri: "README.md", uriBaseId: "%SRCROOT%" } }],
    [1, { "invocations/0/endTimeUtc": "2026-12-01T00:00:00Z" }],
    [1, { "tool/driver/rules/1/id": "", "tool/driver/informationUri": "ftp://example.com" }],
    [1, { "tool/driver/rules/1/id": "https://example.com/rule" }],
    [1, { "tool/driver/rules/1/id": "naming", "results/1/guid": "f0000000-0005-4607-8809-0a0b0c0d0e0f" }],
    [1, { "tool/driver/rules/0/helpUri": "javascript:alert(1)" }],
    [1, { "tool/driver/rules/0/help/markdown": "本文だけ" }],
    [
      1,
      {
        "tool/driver/rules": [],
        [NOTICES]: [],
        "results/0/ruleId": undefined,
        "results/0/ruleIndex": undefined,
        "results/2": undefined,
        "results/1": undefined
      }
    ],
    [1, { "tool/driver/rules": [], [NOTICES]: [], "results/0/ruleId": undefined }],
    [1, { [`${NOTICES}/0/associatedRule`]: { id: "none" } }],
    [1, { "originalUriBaseIds/CRITERIA": undefined }],
    [1, { "results/0/message": { text: "{0}と{1}", arguments: ["1つ目"] } }],
    [0, { "results/0/message": { text: "{1}と{0}と{{0}}と{x}", arguments: ["1つ目", "{1}"] } }],
    [1, { [`${REPLIES_PATH}/1/message/text`]: " " }],
    [1, { [`${REPLIES_PATH}/1/author/kind`]: "agent" }],
    [1, { [`${REPLIES_PATH}/1/author/name`]: "" }],
    [1, { [`${REPLIES_PATH}/1/id`]: "ee000000-0005-4607-8809-0a0b0c0d0e0f" }],
    [0, { [VERSIONS]: [FIRST_VERSION, version("2026-12-12T02:00:00Z", " 途中 "), version("2026-12-12T02:00:00.000Z", LAST_TEXT)] }],
    [1, { [VERSIONS]: {} }],
    [1, { [VERSIONS]: [] }],
    [1, { [VERSIONS]: [version(FIRST_VERSION.timeUtc, LAST_TEXT)] }],
    [1, { [VERSIONS]: [1] }],
    [1, { [VERSIONS]: [{ message: { text: "前の理由" } }] }],
    [1, { [VERSIONS]: [{ ...FIRST_VERSION, message: "前の理由" }] }],
    [1, { [VERSIONS]: [{ ...FIRST_VERSION, message: {} }] }],
    [1, { [VERSIONS]: [FIRST_VERSION, version("2026-12-12 02:00:00", LAST_TEXT)] }],
    [1, { [VERSIONS]: [version(FIRST_VERSION.timeUtc, " "), version("2026-12-12T02:00:00.000Z", LAST_TEXT)] }],
    [1, { [VERSIONS]: [FIRST_VERSION, version("2026-12-12T00:30:00.000Z", LAST_TEXT)] }],
    [1, { [VERSIONS]: [version("2026-12-12T01:30:00.000Z", "前の理由"), version("2026-12-12T02:00:00.000Z", LAST_TEXT)] }],
    [1, { [VERSIONS]: [FIRST_VERSION, version("2026-12-12T02:00:00.000Z", "違う理由")] }],
    [1, { "results/0/suppressions": [] }],
    [1, { "results/1/suppressions": [{ kind: "external", status: "accepted", justification: "x" }] }],
    [0, { "results/1/suppressions": [{ kind: "inSource" }] }],
    [1, { "artifacts/6": listed("src/app/main.c", "%SRCROOT%", []) }],
    [1, { "artifacts/1/properties": { reviewRun: { previous: { uri: "src/app/main.c", uriBaseId: "BEFORE", index: 1 } } } }],
    [1, { "artifacts/1/properties": { reviewRun: { previous: { uri: "src/app/main.c", uriBaseId: "BEFORE", index: 9 } } } }],
    [0, { "artifacts/1/properties": { reviewRun: { previous: { uri: "src/app/main.c", uriBaseId: "BEFORE" } } } }]
  ]
}

const editedCase = ({ fullResults }: Reference): ContractCase => {
  const kinds = ["revisions", "folders", "paths"] as const
  const cases = kinds.flatMap((kind) => EDITED[kind].map(([exitCode, edits]) => ({ exitCode, text: edited(fullResults[kind], edits) })))

  return {
    name: "項目どうしが食い違う結果ファイル",
    files: numbered(cases.map(({ text }) => text)),
    steps: cases.map(({ exitCode }, index) => [exitCode, "findings", "--result", `r/${index}.reviewdesk.sarif`] as const)
  }
}

interface Moved {
  readonly snapshot: string
  readonly current?: string
  readonly region: { readonly startLine: number; readonly endLine?: number }
  readonly fixed?: string
}

const reversedLines = (count: number): Moved => {
  const lines = Array.from({ length: count }, (_, at) => String(at))

  return { snapshot: lines.join("\n"), current: lines.toReversed().join("\n"), region: { startLine: count } }
}

const LONGEST_MATCHED_REVERSAL = 982

const MOVED: ReadonlyArray<Moved> = [
  { snapshot: "a\nb\nc", region: { startLine: 2 } },
  { snapshot: "a\nb\nc", current: "x\na\nb\nc", region: { startLine: 2, endLine: 3 } },
  { snapshot: "a\nb\nc", current: "a\nb\nx\nc", region: { startLine: 2, endLine: 3 } },
  { snapshot: "a\nb\nc", current: "a\nc", region: { startLine: 2 } },
  { snapshot: "{\na\n}\n{\nb\n}\n", current: "{\nb\n}\n{\na\n}\n{\n", region: { startLine: 5, endLine: 6 } },
  { snapshot: "{\na\n}\n{\nb\n}\n", current: "}\n{\nb\n}\n{\na\n", region: { startLine: 1, endLine: 2 } },
  { snapshot: "a\nb\nc", current: "a\nB\nb\nc", region: { startLine: 2 }, fixed: "B\nb" },
  { snapshot: "a\nb\nc", current: "b\na\nb\nc", region: { startLine: 2 }, fixed: "b" },
  { snapshot: "a\nb\nc", current: "a\nb\nd", region: { startLine: 2 }, fixed: "b\nc" },
  { snapshot: "a\r\nb\r\nc", current: "a\nb\nc", region: { startLine: 3 } },
  { snapshot: lineNumbers("前", 300), current: lineNumbers("後", 300), region: { startLine: 1 } },
  { snapshot: "一\n二\n".repeat(300), current: "二\n一\n一\n".repeat(400), region: { startLine: 90, endLine: 91 } },
  reversedLines(LONGEST_MATCHED_REVERSAL),
  reversedLines(LONGEST_MATCHED_REVERSAL + 1)
]

const uriOf = (index: number) => ({ uri: `${index}.c`, uriBaseId: "%SRCROOT%", index })

const movedCase = ({ fullResults }: Reference): ContractCase => {
  const results = MOVED.map(({ region, fixed }, index) => ({
    guid: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    ruleId: "naming",
    level: "note",
    message: { text: "m" },
    locations: [{ physicalLocation: { artifactLocation: uriOf(index), region } }],
    ...(fixed === undefined
      ? {}
      : {
          fixes: [
            {
              description: { text: "d" },
              artifactChanges: [
                { artifactLocation: uriOf(index), replacements: [{ deletedRegion: region, insertedContent: { text: fixed } }] }
              ]
            }
          ]
        })
  }))

  const artifacts = MOVED.map(({ snapshot }, index) => ({
    location: { uri: `${index}.c`, uriBaseId: "%SRCROOT%" },
    roles: ["analysisTarget"],
    contents: { text: snapshot }
  }))

  return {
    name: "編集した後のファイルでの指摘の位置",
    files: {
      "moved.sarif": edited(fullResults.paths, { artifacts, results }),
      ...Object.fromEntries(MOVED.flatMap(({ current }, index) => (current === undefined ? [] : [[`${index}.c`, current]])))
    },
    steps: [[0, "findings", "--result", "moved.sarif"]]
  }
}

const FOREIGN = `{
  "version": "2.1.0", "zeta": 1, "10": "ten", "9": "nine",
  "numbers": [1.0, -0, 0.1, 1e21, 1E-7, 123456789012345678901234567890, 0.000001, 1.7976931348623157e308, 5e-324, 1e999, 100000000000000000000],
  "text": "\\u65e5\\u2028\\ud800\\u007f\\/",`

const withForeignFields = (text: string): string => {
  const own = '{"kind": "external", "status": "accepted", "justification": "仕様どおり。"}'
  const foreign = '{"kind": "inSource", "note": 1}'

  return JSON.stringify(JSON.parse(text))
    .replace(/^\{"\$schema":"[^"]+","version":"2.1.0",/u, FOREIGN)
    .replace(/"suppressions":\[[^\]]+\]/u, `"suppressions": [${foreign}, ${own}]`)
    .replace(
      '"replies":[{',
      '"tags": ["x"], "replies":[{"versions": [{"timeUtc": "2026-12-12T00:00:00.000Z", "message": {"text": "前の文"}, "x": 1}, {"timeUtc": "2026-12-12T09:00:00Z", "message": {"text": "{0} 🙂"}}], "extra": {"2": 1, "1": 2}, '
    )
    .replace("直した。", "{0} 🙂")
}

const REPLY = ["--author", "GitHub Copilot", "--message", "{直した}\n🙂 \\ \"'"]

const replyTo = (exitCode: ExpectedStep[0], file: string, guid: string, ...more: ReadonlyArray<string>): ExpectedStep => [
  exitCode,
  "reply",
  "--result",
  file,
  "--finding",
  guid,
  ...more
]

const guidsOf = (text: string): ReadonlyArray<string> =>
  nodesOf(parsed(text)).flatMap(([path, value]) =>
    path[2] === "results" && path[4] === "guid" && path.length === 5 && Predicate.isString(value) ? [value] : []
  )

const EXACT_FOREIGN = {
  zeta: [1, 0.5, -2.25, 1e21, 9_007_199_254_740_992, 1.797_693_134_862_315_7e308, 5e-324],
  "runs/0/vendor": { b: null, a: { 日本語: "\u2028🙂", empty: [] } },
  "runs/0/tool/driver/semanticVersion": "1.2.3",
  "runs/0/results/1/rank": 12.5,
  "runs/0/results/0/properties/tags": ["x"],
  "runs/0/results/0/properties/reviewRun/extra": false,
  "runs/0/results/0/suppressions": [{ kind: "inSource", note: 1 }]
} satisfies Readonly<Record<string, Json>>

const withoutReplies = (text: string): string => withEdits(text, { "runs/0/results/0/properties/reviewRun/replies": undefined })

export const preservationCase = ({ fullResults }: Reference) => {
  const file = "foreign.reviewdesk.sarif"
  const before = withEdits(withoutReplies(fullResults.paths), EXACT_FOREIGN)

  return {
    contract: {
      name: "知らない項目のある結果ファイルへの返信",
      files: { [file]: before },
      steps: [replyTo(0, file, guidsOf(before)[0] ?? "", ...REPLY)]
    } satisfies ContractCase,
    before: parsed(before),
    unmanaged: (text: string) => parsed(withoutReplies(text))
  }
}

const currentFiles = ({ contentsOf }: Reference): Files => ({
  "src/app/main.c": `// 足した行\n${contentsOf("src/app/main.c")}`,
  "src/app/util.c": contentsOf("src/app/util.c"),
  "README.md": contentsOf("README.md").replaceAll(/^line 1\d+ +\n/gmu, "変えた行\n"),
  "日本語/ファイル.txt": contentsOf("日本語/ファイル.txt").replaceAll("\n", "\r\n"),
  "src/lib/a b.ts": contentsOf("after/src/lib/a b.ts"),
  "after/src/app/main.c": contentsOf("after/src/app/main.c").replace("line 2 ", "emoji 🙂\nline 2 "),
  "after/README.md": new Uint8Array([0xff, 0xfe])
})

const sampledCase = (reference: Reference): ContractCase => {
  const texts = [...Object.values(reference.fullResults), ...reference.sampledResults(24)]

  return {
    name: "様々な結果ファイルのfindingsとreply",
    files: { ...currentFiles(reference), ...numbered(texts) },
    steps: texts.flatMap((text, index) => {
      const file = `r/${index}.reviewdesk.sarif`
      const list: ReadonlyArray<ExpectedStep> = [[0, "findings", "--result", file]]

      return list.concat(
        guidsOf(text).map((guid) => replyTo(0, file, guid, ...REPLY)),
        list
      )
    })
  }
}

const REPLIES: ReadonlyArray<ReadonlyArray<string>> = ["open", "completed", "not_planned", undefined].flatMap((state) =>
  ["書いた。", "", " \u3000"].map((message) =>
    ["--author", "a", "--message", message].concat(state === undefined ? [] : ["--state", state])
  )
)

const ALLOWED = new Set([
  "open 書いた。",
  "open completed 書いた。",
  "open completed ",
  "open completed  \u3000",
  ...["completed", "not_planned"].flatMap((state) => [
    `${state} 書いた。`,
    `${state} open 書いた。`,
    `${state} open `,
    `${state} open  \u3000`
  ])
])

const responseCase = ({ resultsInState }: Reference): ContractCase => {
  const cases = Object.entries(resultsInState).flatMap(([current, text]) =>
    REPLIES.map((args) => {
      const [, , , message = "", , state] = args
      const label = [current, ...(state === undefined ? [] : [state]), message].join(" ")

      return { text, args, exitCode: ALLOWED.has(label) ? (0 as const) : (1 as const) }
    })
  )

  return {
    name: "状態ごとに許される返信",
    files: numbered(cases.map(({ text }) => text)),
    steps: cases.map(({ text, args, exitCode }, index) => replyTo(exitCode, `r/${index}.reviewdesk.sarif`, guidsOf(text)[0] ?? "", ...args))
  }
}

const refusedCase = ({ fullResults }: Reference): ContractCase => {
  const [guid = ""] = guidsOf(fullResults.paths)
  const [first, second] = ["2026-12-12T00:00:00.000Z", "2026-12-12T01:00:00.000Z"]
  const reordered = fullResults.paths.replace(first, "2026-12-12T01:00:00.5Z")
  const later = fullResults.paths.replace(second, "9999-01-01T00:00:00Z")
  const file = "foreign.reviewdesk.sarif"

  return {
    name: "読めない結果ファイルと、知らない項目のある結果ファイル",
    files: {
      "later.sarif": later,
      "reordered.sarif": reordered,
      "reordered-open.sarif": reordered.replace(/"suppressions": \[[^\]]+\]/u, '"suppressions": []'),
      "bom.sarif": `\u{FEFF}${fullResults.paths}`,
      "binary.sarif": new Uint8Array([0xff]),
      folder: "x",
      [file]: withForeignFields(fullResults.paths)
    },
    steps: [
      replyTo(1, "later.sarif", guid, ...REPLY),
      replyTo(1, "bom.sarif", "00000000-0000-4000-8000-000000000000", ...REPLY),
      replyTo(1, "bom.sarif", guid, "--author", " ", "--message", "m"),
      replyTo(0, "bom.sarif", guid, ...REPLY),
      [1, "findings", "--result", "reordered.sarif"],
      [0, "findings", "--result", "reordered-open.sarif"],
      replyTo(0, "reordered-open.sarif", guid, ...REPLY),
      [1, "findings", "--result", "missing.sarif"],
      [1, "findings", "--result", "binary.sarif"],
      [1, "findings", "--result", "."],
      [1, "findings", "--result", "../outside.sarif"],
      replyTo(1, "missing.sarif", guid, ...REPLY),
      [0, "findings", "--result", file],
      replyTo(0, file, guid, ...REPLY, "--state", "open"),
      [0, "findings", "--result", file]
    ]
  }
}

const SAVE_TARGET = ["save", "--start-time", "2026-12-13T07:35:03.250Z", "--target"]

const SAVE = [...SAVE_TARGET, "src"]

const revisionTo = (folder: string): string =>
  JSON.stringify({
    before: { repositoryUri: "https://github.com/example/app.git", revisionId: "1111111" },
    after: { folder },
    changes: [{ status: "added", after: "a.c" }]
  })

const findingAt = (file: string) => JSON.stringify({ findings: [{ file, startLine: 1, message: "m" }] })

const ruledBy = (file: string) => JSON.stringify({ criterion: { file }, findings: [] })

const diffedWith = (changes: string): ReadonlyArray<string> => ["--diff", "added.patch", "--changes", changes, "--before-dir", "out/before"]

const locatedSteps = (guid: string): ReadonlyArray<ExpectedStep> => [
  [0, "validate", "--target", `${ROOT}/repo/src/a.c`, "--findings", `${ROOT}/repo/plain.json`],
  [0, "validate", ...diffedWith("changes-in.json").map((value) => (/^[a-z]/u.test(value) ? `${ROOT}/repo/${value}` : value))],
  [0, ...SAVE_TARGET, `${ROOT}/repo`, "--findings", "plain.json", "--history", `${ROOT}/repo/fresh/deep`],
  [0, "findings", "--result", `${ROOT}/repo/seen.sarif`],
  replyTo(0, `${ROOT}/repo/seen.sarif`, guid, ...REPLY),
  [1, "validate", "--findings", `${ROOT}/repo/missing.json`, "--unfinished-criterion", `${ROOT}/entrance/missing.md`],
  [1, "validate", "--findings", `${ROOT}/repo/naming.md/deep`],
  [1, "validate", "--target", `${ROOT}/repo/naming.md/deep`],
  ...["loop1", "loop1/x", "loop1/x/y", "looped", "looped/x"].flatMap((path): ReadonlyArray<ExpectedStep> => [
    [1, "validate", "--target", path],
    [1, "validate", "--target", `../repo/${path}`],
    [1, "validate", "--findings", `${ROOT}/repo/${path}`]
  ]),
  [1, "validate", "--target", "../repo/src/a.c."],
  [1, "validate", "--target", "../repo/out/a.c"],
  [1, "validate", "--target", `${ROOT}/repo/lost`],
  [1, "validate", "--target", "../repo/chained"],
  [1, "validate", "--target", "chained"],
  [1, ...SAVE, "--findings", "plain.json", "--history", "../repo/gone/new"],
  [1, "findings", "--result", "../outside/r.sarif"]
]

export const linkCase = ({ fullResults }: Reference): ContractCase => {
  const [guid = ""] = guidsOf(fullResults.paths)

  return {
    name: "ワークスペースの中と外を指すリンク",
    files: {
      "outside/a.c": "ワークスペースの外\n",
      "outside/naming.md": "# 命名\n",
      "outside/ruled.json": '{"criterion": {"file": "naming.md"}, "findings": []}',
      "outside/before/b.c": "x",
      "outside/r.sarif": fullResults.paths,
      "repo/src/a.c": "int a;\n",
      "repo/naming.md": "# 命名\n",
      "repo/rules/r.md": "# 規則\n",
      "repo/saved/.keep": "",
      "repo/moved.sarif": fullResults.paths.replaceAll("src/app/", "out/app/"),
      "repo/seen.sarif": fullResults.paths,
      "repo/added.patch": "--- /dev/null\n+++ a.c\n@@ -0,0 +1 @@\n+x\n",
      "repo/changes-out.json": revisionTo("out"),
      "repo/changes-in.json": revisionTo("in"),
      "repo/plain.json": findingAt("src/a.c"),
      "repo/through-out.json": findingAt("out/a.c"),
      "repo/through-in.json": findingAt("in/a.c"),
      "repo/real.json": ruledBy(`${ROOT}/repo/naming.md`),
      "repo/entered.json": ruledBy(`${ROOT}/entrance/r.md`),
      "repo/other-case.json": ruledBy(`${ROOT}/repo/RULES/R.md`),
      "repo/entered-other-case.json": ruledBy(`${ROOT}/entrance/R.MD`),
      "repo/written.json": ruledBy("naming.md")
    },
    links: {
      "repo/out": "outside",
      "repo/in": "repo/src",
      "repo/gone": "outside/missing",
      "repo/lost": "repo/missing",
      "repo/chained": "repo/out/missing",
      "repo/loop1": "repo/loop2",
      "repo/loop2": "repo/loop1",
      "repo/looped": "repo/loop1/x",
      "repo/history": "repo/saved",
      linked: "repo",
      entrance: "repo/rules"
    },
    cwd: "linked",
    steps: [
      [1, ...SAVE, "--findings", "through-out.json"],
      [1, ...SAVE, "--findings", "plain.json", "--history", "out"],
      [1, ...SAVE, "--findings", "plain.json", "--history", "out/new/deep"],
      [1, ...SAVE, "--findings", "plain.json", "--history", "gone"],
      [1, "validate", "--target", "out/a.c"],
      [1, "validate", "--target", "out"],
      [1, "validate", "--target", "gone"],
      [1, "validate", "--target", "lost"],
      [1, "validate", "--target", "lost/a.c"],
      [1, "validate", "--findings", "lost"],
      [1, "validate", "--findings", "real.json", "--findings", "written.json"],
      ...["entered", "other-case", "entered-other-case"].map(
        (name) => [1, "validate", "--findings", `${name}.json`, "--unfinished-criterion", "rules/r.md"] as const
      ),
      [1, "validate", ...diffedWith("changes-out.json")],
      [1, "findings", "--result", "out/r.sarif"],
      [1, "findings", "--result", "moved.sarif"],
      replyTo(1, "out/r.sarif", guid, ...REPLY),
      [0, "validate", ...diffedWith("changes-in.json")],
      [0, "validate", "--findings", "out/ruled.json", "--unfinished-criterion", "out/naming.md"],
      [0, "validate", "--target", "in/a.c"],
      [0, ...SAVE_TARGET, "in", "--findings", "real.json", "--history", "saved"],
      [0, ...SAVE, "--unfinished-criterion", `${ROOT}/repo/naming.md`, "--history", "saved"],
      [0, ...SAVE, "--findings", "through-in.json", "--history", "history"],
      [0, ...SAVE, "--findings", "plain.json", "--history", "saved/new"],
      ...locatedSteps(guid)
    ]
  }
}

export const resultCases = (reference: Reference): ReadonlyArray<ContractCase> => [
  sampledCase(reference),
  editedCase(reference),
  movedCase(reference),
  responseCase(reference),
  refusedCase(reference)
]
