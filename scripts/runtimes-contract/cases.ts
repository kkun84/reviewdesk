import type { JsonValue } from "fast-check"

export type Files = Readonly<Record<string, string | Uint8Array>>

export type Links = Readonly<Record<string, string>>

export type ExpectedStep = readonly [exitCode: 0 | 1 | 2, ...argv: ReadonlyArray<string>]

export type Naming = "short" | "long"

export interface ContractCase {
  readonly name: string
  readonly files: Files
  readonly links?: Links
  readonly cwd?: string
  readonly naming?: Naming
  readonly steps: ReadonlyArray<ExpectedStep>
}

export const ROOT = "{root}"

export const OTHER_CASE_ROOT = "{rOOT}"

export const OTHER_NAME_ROOT = "{other-name-root}"

const START = "2026-12-13T07:35:03.250Z"

const lines = (...texts: ReadonlyArray<string>): string => texts.map((text) => `${text}\n`).join("")

const NAMING = lines("---", "shortDescription: 命名", "fullDescription: 名前を見る。", "---", "# 見出し", "", "```c", "int tmp2;", "```")

const SOURCES = {
  "rc/naming.md": NAMING,
  "rc/plain.md": "本文だけ\n",
  "src/a.c": lines("int a;", "", "  return a; // {0} 🙂", "end"),
  "src/crlf.c": "one\r\ntwo\r\nthree",
  "src/日本語/空 白.txt": "一行\n",
  "src/z/nested.md": "x",
  "binary.dat": new Uint8Array([97, 0, 98]),
  "latin1.txt": new Uint8Array([0x63, 0x61, 0x66, 0xe9])
} satisfies Files

const findings = (...items: ReadonlyArray<JsonValue>): string => JSON.stringify({ findings: items })

const ruled = (criterion: JsonValue, ...items: ReadonlyArray<JsonValue>): string => JSON.stringify({ criterion, findings: items })

const at = (file: string, startLine: number, more: Readonly<Record<string, JsonValue>> = {}) => ({ file, startLine, message: "m", ...more })

const ARGUMENTS: ContractCase = {
  name: "引数の誤り",
  files: { "f.json": findings(), "日本 語.json": findings() },
  steps: [
    [2],
    [2, ""],
    [2, "nope"],
    [2, "Validate"],
    [2, "--target", "src"],
    [2, "table", "--result", "r.sarif"],
    [2, "begin"],
    [2, "validate"],
    [2, "validate", "src"],
    [2, "validate", "-x"],
    [2, "validate", "--"],
    [2, "validate", "--bogus"],
    [2, "validate", "--bogus=1"],
    [2, "validate", "--Target", "src"],
    [2, "validate", "--history", ".review-history"],
    [2, "validate", "--target"],
    [2, "validate", "--target", ""],
    [2, "validate", "--target="],
    [2, "validate", "--target", "--findings", "f.json"],
    [2, "validate", "--diff", "a", "--diff", "b"],
    [2, "validate", "--diff", "d.patch"],
    [2, "validate", "--changes", "c.json"],
    [2, "validate", "--before-dir", "before"],
    [2, "validate", "--target", "src", "--after-dir", "after"],
    [2, "validate", "--findings", "f.json", "余分な引数"],
    [2, "save"],
    [2, "save", "--target", "src"],
    [2, "save", "--findings", "f.json"],
    [2, "save", "--start-time", START, "--start-time", START],
    [2, "findings"],
    [2, "findings", "--finding", "g"],
    [2, "reply"],
    [2, "reply", "--result", "r"],
    [2, "reply", "--result", "r", "--finding", "g"],
    [2, "reply", "--result", "r", "--finding", "g", "--author", "a"],
    [2, "reply", "--result", "r", "--finding", "g", "--author", "a", "--state", "done"],
    [2, "reply", "--result", "r", "--finding", "g", "--author", "a", "--state", "done", "--message", "m"],
    [2, "reply", "--result", "r", "--finding", "g", "--author", "", "--message", "m"],
    [0, "validate", "--findings=f.json"],
    [0, "validate", "--findings", "./日本 語.json"],
    [0, "validate", "--findings", `${ROOT}/f.json`],
    [1, "validate", "--findings", "--bogus"],
    [1, "validate", "--findings=--target"]
  ]
}

const TARGETS: ContractCase = {
  name: "--targetの対象",
  files: { ...SOURCES, "f.json": findings() },
  steps: [
    [0, "validate", "--target", "."],
    [0, "validate", "--target", "src/a.c"],
    [0, "validate", "--target", "src/"],
    [0, "validate", "--target", "./src/../src/日本語"],
    [0, "validate", "--target", `${ROOT}/src`],
    [0, "validate", "--target", "src", "--target", "src", "--target", "src/a.c"],
    [1, "validate", "--target", ".."],
    [1, "validate", "--target", "../outside", "--target", "/", "--target", "missing"],
    [1, "validate", "--target", "missing", "--target", "src/missing.c", "--target", "src"],
    [1, "validate", "--target", "src/a.c/deep"],
    [1, "validate", "--target", "missing/deep.c"],
    [1, "validate", "--target", "missing", "--findings", "missing.json"],
    [0, "save", "--start-time", START, "--target", "src", "--target", "rc/naming.md", "--findings", "f.json"],
    [0, "save", "--start-time", START, "--target", ".", "--findings", "f.json", "--history", "out/reviews"],
    [0, "save", "--start-time", START, "--target", ".", "--findings", "f.json", "--history", `${ROOT}/out/reviews/`],
    [0, "save", "--start-time", START, "--target", "f.json", "--target", "out", "--findings", "f.json", "--history", "out"]
  ]
}

const SAVE_OPTIONS: ContractCase = {
  name: "saveの履歴フォルダと開始日時",
  files: { ...SOURCES, "f.json": findings(), occupied: "ファイル" },
  steps: [
    [0, "save", "--target", "src", "--findings", "f.json"],
    [0, "save", "--target", "src", "--findings", "f.json", "--start-time", "2026-02-28T23:59:59Z"],
    [0, "save", "--target", "src", "--findings", "f.json", "--start-time", "2024-02-29T00:00:00.123456Z"],
    [1, "save", "--target", "src", "--findings", "f.json", "--start-time", "2026-02-29T00:00:00Z"],
    [1, "save", "--target", "src", "--findings", "f.json", "--start-time", "2026-13-01T00:00:00Z"],
    [1, "save", "--target", "src", "--findings", "f.json", "--start-time", "2026-12-13T24:00:00Z"],
    [1, "save", "--target", "src", "--findings", "f.json", "--start-time", "2026-12-13T07:35:03+09:00"],
    [1, "save", "--target", "src", "--findings", "f.json", "--start-time", "9999-12-31T23:59:59Z"],
    [1, "save", "--target", "src", "--findings", "f.json", "--history", "."],
    [1, "save", "--target", "src", "--findings", "f.json", "--history", "../out"],
    [1, "save", "--target", "missing", "--findings", "missing.json", "--history", "../out"],
    [1, "save", "--target", "src", "--findings", "f.json", "--history", "occupied"]
  ]
}

const CRITERION_TEXTS = {
  "c/heading.md": "\n文章\n   ### 見出し {0} ##  \n## 次\n",
  "c/title.md": lines(
    "---",
    "title: 'It''s 題'",
    "name: 名前",
    "description: >-",
    "  折り返した",
    "  説明",
    "helpUri: https://example.com/a",
    "---"
  ),
  "c/quoted.md": lines("---", 'name: "引用\\u3042 \\"x\\""', "description: |", "  1行目", "", "  2行目", "next: x", "---", "# 見出し"),
  "c/broken-quote.md": lines("---", 'name: "閉じて\\x"', "helpUri: ftp://example.com/", "---"),
  "c/crlf.md": "---\r\nname: CRLF\r\n---\r\n# 見出し\r\n",
  "c/empty-front.md": "---\n---\ntitle: 本文\n---\n# 空のフロントマターの後\n",
  "c/unclosed.md": "---\nname: 閉じていない\n# 見出し\n",
  "c/long.md": `# ${"長".repeat(1023)}🙂の後\n`,
  "c/surrogate.md": lines("---", 'name: "途中\\ud83d"', "---"),
  "c/bom.md": "\u{FEFF}# BOMの後\n",
  "c/fences.md": lines("本文", "````md", "```c", "{0} {{x}}", "```", "````"),
  "c/csharp.md": lines("# C# ", "本文"),
  "c/tab-closed.md": "##\tC#\t##\t\n",
  "c/code-first.md": lines("```sh", "# comment", "```", "", "~~~", "```", "# 波線の中", "~~~~", "\t# 字下げしたコード", "## 命名規則"),
  "c/code-inline.md": lines("``` a`b", "# 見出し"),
  "c/code-longer.md": lines("````", "# 1", "```", "# 2", "```` x", "# 3", "  ````` ", "# 閉じた後"),
  "c/code-unclosed.md": lines("  ```", "# comment"),
  "c/empty.md": "",
  "c/no-extension": "x",
  "c/.hidden": "x",
  "skills/check-names/SKILL.md": lines("---", "description: スキルの説明", "---"),
  "skills/named/SKILL.md": lines("---", "name: named-skill", "description: スキルの説明", "---"),
  "c/日本語 観点.md": "x"
} satisfies Files

const CRITERIA: ContractCase = {
  name: "観点ファイルの題名と説明",
  files: {
    ...SOURCES,
    ...CRITERION_TEXTS,
    "given-title.json": ruled({ file: "rc/naming.md", title: "渡した題名" }, at("src/a.c", 1)),
    ...Object.fromEntries(Object.keys(CRITERION_TEXTS).map((file, index) => [`f${index}.json`, ruled({ file }, at("src/a.c", 1))]))
  },
  steps: [
    [
      0,
      "save",
      "--start-time",
      START,
      "--target",
      "src",
      "--findings",
      "given-title.json",
      ...Object.keys(CRITERION_TEXTS).flatMap((_, index) => ["--findings", `f${index}.json`]),
      "--unfinished-criterion",
      "rc/plain.md"
    ],
    [0, "save", "--start-time", START, "--target", "src", "--unfinished-criterion", "rc/naming.md"]
  ]
}

const CRITERION_PATHS: ContractCase = {
  name: "観点ファイルの指定",
  files: {
    ...SOURCES,
    "none.json": findings(),
    "none2.json": findings(at("src/a.c", 1)),
    "absolute.json": ruled({ file: `${ROOT}/rc/naming.md` }, at("src/a.c", 1)),
    "other-case.json": ruled({ file: `${OTHER_CASE_ROOT}/rc/naming.md` }, at("src/a.c", 1)),
    "windows.json": ruled({ file: "rc\\naming.md" }),
    "dots.json": ruled({ file: "./rc//naming.md" }),
    "plain.json": ruled({ file: "rc/plain.md" }),
    "missing.json": ruled({ file: "rc/missing.md" }),
    "missing-absolute.json": ruled({ file: "/no/such/criterion.md" }),
    "shared.json": ruled({ file: "//localhost/no-such-share/rules/r.md" }),
    "share-root.json": ruled({ file: "//localhost/no-such-share" }),
    "folder.json": ruled({ file: "rc" }),
    "binary.json": ruled({ file: "binary.dat" }),
    "latin1.json": ruled({ file: "latin1.txt" }),
    "up.json": ruled({ file: "../criterion.md" }),
    "scheme.json": ruled({ file: "https://example.com/a.md" }),
    "null.json": ruled(null),
    "extra.json": ruled({ file: "rc/naming.md", label: "x", 別: 1 }),
    "number.json": ruled({ file: 1 }),
    "empty.json": ruled({ file: "" }),
    "empty-title.json": ruled({ file: "rc/naming.md", title: "" }),
    "long-title.json": ruled({ file: "rc/naming.md", title: "長".repeat(1025) }),
    "longest-title.json": ruled({ file: "rc/naming.md", title: "長".repeat(1024) })
  },
  steps: [
    [0, "save", "--start-time", START, "--target", "src", "--findings", "absolute.json", "--findings", "plain.json"],
    [0, "save", "--start-time", START, "--target", "src", "--findings", "other-case.json"],
    [1, "validate", "--findings", "other-case.json", "--findings", "dots.json"],
    [1, "validate", "--findings", "shared.json", "--unfinished-criterion", "\\\\localhost\\no-such-share\\rules\\r.md"],
    [1, "validate", "--target", "//localhost/no-such-share/src"],
    [1, "validate", "--findings", "share-root.json", "--unfinished-criterion", "\\\\localhost\\no-such-share"],
    [0, "validate", "--findings", "windows.json", "--unfinished-criterion", "rc/plain.md"],
    [0, "validate", "--findings", "longest-title.json"],
    [0, "validate", "--unfinished-criterion", `${ROOT}/rc/plain.md`],
    [1, "validate", "--findings", "none.json", "--findings", "none2.json"],
    [1, "validate", "--findings", "none.json", "--findings", "none2.json", "--unfinished-criterion", "rc/plain.md"],
    [1, "validate", "--findings", "none.json", "--findings", "dots.json", "--findings", "absolute.json"],
    [1, "validate", "--findings", "dots.json", "--unfinished-criterion", "rc/naming.md", "--unfinished-criterion", "../x.md"],
    ...["missing", "folder", "missing-absolute", "binary", "latin1", "up", "scheme", "null"].map(
      (name) => [1, "validate", "--findings", `${name}.json`] as const
    ),
    ...["extra", "number", "empty", "empty-title", "long-title"].map((name) => [1, "validate", "--findings", `${name}.json`] as const),
    [1, "validate", "--unfinished-criterion", "rc/missing.md", "--unfinished-criterion", "binary.dat"]
  ]
}

const GOOD_FINDINGS: ReadonlyArray<JsonValue> = [
  at("src/a.c", 1),
  at("./src/a.c", 1, { startColumn: 5, endColumn: 6, level: "error", message: "波括弧{0}と{{}}と\n改行" }),
  at("src\\crlf.c", 1, { endLine: 2, level: "note", fix: { description: "{説明}", lines: ["ONE", "", "TWO"] } }),
  at("src/crlf.c", 3, { fix: { description: "最後の行を消す", lines: [] } }),
  at("src/a.c", 1, { endLine: 2, endColumn: 1, fix: { description: "消す", lines: [] } }),
  at("src/z/nested.md", 1, { startColumn: 2, endColumn: 2, fix: { description: "1行だけのファイルを空にする", lines: [] } }),
  at("src/日本語/空 白.txt", 1, { message: "制御文字\u0001と\u2028と\u007F" }),
  at("src/a.c", 3, { startColumn: 19, endColumn: 21, message: "絵文字の後 🙂" }),
  at("src/a.c", 5, { startColumn: 1 }),
  at("src/a.c", 1.0)
]

const BAD_FINDINGS: ReadonlyArray<JsonValue> = [
  null,
  "文字列",
  1,
  [],
  {},
  { file: "src/a.c" },
  { file: "src/a.c", startLine: 1 },
  ...[0, -1, 1.5, "1", null, 1e300, true].map((startLine) => ({ file: "src/a.c", startLine, message: "" })),
  ...["", "/abs.c", "../up.c", "c:/x.c", "file:x", ".", "a/../b", null, 5].map((file) => ({ file, startLine: 1, message: "m" })),
  at("src/a.c", 2, { endLine: 1 }),
  at("src/a.c", 2, { startColumn: 3, endColumn: 2 }),
  at("src/a.c", 2, { startColumn: 0 }),
  at("src/a.c", 2, { endColumn: "3" }),
  at("src/a.c", 2, { endLine: 2.5 }),
  at("src/a.c", 1, { level: "info" }),
  at("src/a.c", 1, { level: null }),
  at("src/a.c", 1, { message: "" }),
  at("src/a.c", 1, { message: ["m"] }),
  at("src/a.c", 1, { criterion: "x", 重大度: 1 }),
  at("src/a.c", 1, { toString: 1 }),
  ...[null, [], {}, { description: "" }, { description: "d" }, { description: "d", lines: "x" }].map((fix) => at("src/a.c", 1, { fix })),
  ...[["a\nb"], ["a", "b\r"], [1], ["a", null]].map((fixed) => at("src/a.c", 1, { fix: { description: "d", lines: fixed } })),
  at("src/a.c", 1, { fix: { description: "d", lines: [], more: 1 } })
]

const FINDINGS: ContractCase = {
  name: "指摘ファイルの項目",
  files: {
    ...SOURCES,
    "good.json": `\u{FEFF}${findings(...GOOD_FINDINGS)}`,
    "bad.json": findings(...BAD_FINDINGS),
    "schema.json": JSON.stringify({ $schema: "./findings.schema.json", findings: [] }),
    "outside.json": findings(
      at("src/a.c", 6),
      at("src/a.c", 1, { startColumn: 8 }),
      at("src/a.c", 1, { endColumn: 8 }),
      at("src/a.c", 2, { startColumn: 2 }),
      at("src/a.c", 1, { endLine: 99 }),
      at("src/a.c", 9_007_199_254_740_991)
    ),
    "unreadable.json": findings(
      at("src/missing.c", 1),
      at("src/missing.c", 2),
      at("binary.dat", 1),
      at("latin1.txt", 1),
      at("src", 1),
      at("src/a.c/x", 1),
      at("src/a.c", 99)
    )
  },
  steps: [
    [0, "save", "--start-time", START, "--target", "src", "--findings", "good.json"],
    [0, "validate", "--findings", "good.json"],
    [0, "validate", "--target", "src", "--findings", "good.json"],
    [0, "validate", "--findings", "schema.json"],
    [0, "validate", "--findings", "outside.json"],
    [1, "validate", "--findings", "bad.json"],
    [1, "validate", "--target", "src", "--findings", "outside.json"],
    [1, "save", "--target", "src", "--findings", "unreadable.json"],
    [1, "validate", "--findings", "bad.json", "--findings", "missing.json", "--findings", "good.json"]
  ]
}

const BROKEN_JSON = {
  empty: "",
  blank: " \n",
  open: '{"findings": [',
  "trailing-comma": '{"findings": [],}',
  "trailing-text": '{"findings": []} x',
  "single-quote": "{'findings': []}",
  comment: '{"findings": [] /* c */}',
  nan: '{"findings": [NaN]}',
  infinity: '{"findings": [-Infinity]}',
  "leading-zero": '{"findings": [01]}',
  "bare-dot": '{"findings": [1.]}',
  plus: '{"findings": [+1]}',
  "raw-newline": '{"findings": ["a\nb"]}',
  "bad-escape": '{"findings": ["\\x"]}',
  "short-unicode": '{"findings": ["\\u12"]}',
  "other-space": '{"findings":\u00A0[]}',
  "colon-missing": '{"findings" []}',
  "comma-missing": '{"findings": [1 2]}',
  "bare-key": "{findings: []}",
  latin1: new Uint8Array([0x7b, 0x22, 0xe9, 0x22, 0x3a, 0x31, 0x7d]),
  surrogate: new Uint8Array([0x22, 0xed, 0xa0, 0x80, 0x22]),
  overlong: new Uint8Array([0x22, 0xc0, 0xaf, 0x22]),
  binary: new Uint8Array([0x7b, 0, 0x7d])
} satisfies Readonly<Record<string, string | Uint8Array>>

const ODD_JSON = {
  array: "[]",
  null: "null",
  text: '"x"',
  "no-findings": "{}",
  "null-findings": '{"findings": null}',
  "object-findings": '{"findings": {}}',
  "unknown-keys": '{"b": 1, "10": 1, "2": 1, "findings": [], "a": 1, "-1": 1, "01": 1, "criteria": []}',
  "criterion-text": '{"criterion": "rc/naming.md", "findings": []}',
  "proto-key": '{"__proto__": 1, "findings": []}'
} satisfies Readonly<Record<string, string>>

const JSON_TEXTS: ContractCase = {
  name: "JSONの文法",
  files: {
    ...SOURCES,
    ...Object.fromEntries(Object.entries({ ...BROKEN_JSON, ...ODD_JSON }).map(([name, text]) => [`${name}.json`, text])),
    "repeated.json": '{"findings": [1], "findings": [ ]}',
    "escapes.json":
      '{"findings":[{"file":"src\\/a.c","startLine":1e0,"message":"\\u65e5\\u672c \\ud83d\\ude42 \\ud800 \\b\\f\\n\\r\\t\\"\\\\","level":"note"}]}',
    "exponent.json": '{"findings":[{"file":"src/a.c","startLine":10E-1,"message":"m"}]}'
  },
  steps: [
    ...Object.keys({ ...BROKEN_JSON, ...ODD_JSON }).map((name) => [1, "validate", "--findings", `${name}.json`] as const),
    [0, "validate", "--findings", "repeated.json"],
    [0, "save", "--start-time", START, "--target", "src", "--findings", "escapes.json"],
    [0, "save", "--start-time", START, "--target", "src", "--findings", "exponent.json"],
    [1, "validate", "--findings", "src"]
  ]
}

const REVISION = { repositoryUri: "https://github.com/example/app.git", revisionId: "1111111" }

const MAIN_CHANGE = { status: "modified", before: "main.c", after: "main.c" }

const DIFF_CHANGES = [
  MAIN_CHANGE,
  { status: "renamed", before: "old name.c", after: "sub/new name.c" },
  { status: "copied", before: "main.c", after: "copy.c" },
  { status: "added", after: "追加.c" },
  { status: "added", before: null, after: "quiet.c" },
  { status: "deleted", before: "gone.c" },
  { status: "modified", before: "./quiet2.c", after: ".//quiet2.c" }
]

const DIFF = lines(
  "Index: main.c",
  "===================================================================",
  "--- main.c\t(revision 10)",
  "+++ main.c\t(working copy)",
  "@@ -1,3 +1,4 @@ int main(void)",
  " one",
  "-two",
  "+TWO",
  "+two and a half",
  " three",
  "@@ -10,2 +11,3 @@",
  " ten",
  "+ten and a half",
  "",
  "\\ No newline at end of file",
  "diff --git old name.c sub/new name.c",
  "--- old name.c",
  "+++ sub/new name.c",
  "@@ -1 +1 @@",
  "-a",
  "+b",
  "--- main.c",
  "+++ copy.c",
  "@@ -0,0 +1,2 @@",
  "+++ x",
  "+--- y",
  "--- /dev/null",
  '+++ "\\350\\277\\275\\345\\212\\240.c"',
  "@@ -0,0 +1 @@",
  "+added",
  "--- gone.c",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-gone"
)

const MAIN_AFTER = lines("one", "TWO", "two and a half", "three", "", "", "", "", "", "", "ten", "ten and a half", "")

const DIFF_FILES = {
  "rc/naming.md": NAMING,
  "before/main.c": lines("one", "two", "three", "", "", "", "", "", "", "ten", ""),
  "before/old name.c": "a\n",
  "before/gone.c": "gone\n",
  "before/quiet2.c": "q\n",
  "after/main.c": MAIN_AFTER,
  "after/sub/new name.c": "b\n",
  "after/copy.c": "++ x\n--- y\n",
  "after/追加.c": "added\n",
  "after/quiet.c": "q\n",
  "after/quiet2.c": "Q\n",
  "d.patch": DIFF
} satisfies Files

const changes = (before: JsonValue, after: JsonValue, list: ReadonlyArray<JsonValue> = DIFF_CHANGES): string =>
  JSON.stringify({ before, after, changes: list })

const DIFF_FINDINGS = ruled(
  { file: "rc/naming.md" },
  at("main.c", 2, { endLine: 3, fix: { description: "d", lines: ["2"] } }),
  at("main.c", 12),
  at("sub/new name.c", 1),
  at("copy.c", 2, { level: "note" }),
  at("追加.c", 1)
)

const diffArgs = (changesFile: string, ...more: ReadonlyArray<string>) => ["--diff", "d.patch", "--changes", changesFile, ...more]

const saveRevisions = (changesFile: string): ExpectedStep => [
  0,
  "save",
  "--start-time",
  START,
  ...diffArgs(changesFile, "--before-dir", "before", "--after-dir", "after"),
  "--findings",
  "f.json"
]

const PRIVATE_URIS = [
  ["HTTPS://user:d@mmy@example.com/@scope/app.git?a:b@c", "file:///C:/Users/me/app/"],
  ["ssh://git:dummy@example.com:22/a@b", "FILE://host/share/app"],
  ["SSH://me@example.org:d:u@example.com/a", "file:///C:\\Users\\me\\app"],
  ["svn+ssh://me:dummy@example.com/a", "c:\\Users\\me\\app"],
  ["svn://me:dummy@example.com#a:b@c", "file:///日本/app"]
] as const

const DIFFS: ContractCase = {
  name: "差分の状態と変更",
  files: {
    ...DIFF_FILES,
    "f.json": DIFF_FINDINGS,
    "revisions.json": changes(
      { ...REVISION, label: "stash@{0} {{x}}" },
      { ...REVISION, revisionId: "2222222", branch: "topic", label: "" }
    ),
    "folders.json": changes({ folder: "./before/", label: "変更前" }, { folder: "after" }),
    "mixed.json": changes(REVISION, { folder: "after", label: "作業ツリー" }),
    ...Object.fromEntries(
      PRIVATE_URIS.map(([before, after], index) => [
        `private${index}.json`,
        changes({ repositoryUri: before, revisionId: "1" }, { repositoryUri: after, revisionId: "2" })
      ])
    ),
    "svn.json": changes({ repositoryUri: "svn://日本/repo", revisionId: "10" }, { folder: "after" }, [MAIN_CHANGE])
  },
  steps: [
    [
      0,
      "save",
      "--start-time",
      START,
      ...diffArgs("revisions.json", "--before-dir", "before", "--after-dir", `${ROOT}/after`),
      "--findings",
      "f.json"
    ],
    ...PRIVATE_URIS.map((_, index) => saveRevisions(`private${index}.json`)),
    [0, "save", "--start-time", START, ...diffArgs("folders.json"), "--findings", "f.json"],
    [0, "save", "--start-time", START, ...diffArgs("mixed.json", "--before-dir", "before"), "--findings", "f.json"],
    [0, "save", "--start-time", START, ...diffArgs("mixed.json", "--before-dir", "before"), "--unfinished-criterion", "rc/naming.md"],
    [0, "validate", ...diffArgs("folders.json")],
    [0, "validate", ...diffArgs("folders.json"), "--findings", "f.json"],
    [1, "validate", ...diffArgs("svn.json", "--before-dir", "before")],
    [1, "validate", ...diffArgs("revisions.json")],
    [1, "validate", ...diffArgs("folders.json", "--before-dir", "before", "--after-dir", "after")],
    [1, "validate", ...diffArgs("mixed.json", "--before-dir", "missing")],
    [1, "validate", ...diffArgs("missing.json"), "--findings", "missing2.json"],
    [1, "validate", "--diff", "missing.patch", "--changes", "folders.json"],
    [1, "validate", "--diff", "missing.patch", "--changes", "f.json"]
  ]
}

const BAD_CHANGES: ReadonlyArray<JsonValue> = [
  null,
  [],
  {},
  { status: "moved" },
  { status: "added", after: "a", 理由: 1 },
  ...["added", "deleted", "modified", "renamed", "copied"].flatMap((status) => [
    { status },
    { status, before: "a", after: "b" },
    { status, before: "a" },
    { status, after: "b" }
  ]),
  ...[1, "", "../x", "/x", "c:\\x"].flatMap((path) => [
    { status: "added", after: path },
    { status: "deleted", before: path }
  ])
]

const STATES = {
  null: null,
  empty: {},
  text: "before",
  "folder-and-revision": { folder: "before", revisionId: "1" },
  "folder-and-branch": { folder: "before", branch: "main" },
  "folder-number": { folder: 1 },
  "folder-null": { folder: null },
  "folder-up": { folder: "../before" },
  "folder-absolute": { folder: "/before" },
  "folder-extra": { folder: "before", kind: "x" },
  "label-number": { folder: "before", label: 1 },
  "revision-extra": { ...REVISION, workingTree: true },
  "relative-uri": { ...REVISION, repositoryUri: "app.git" },
  "blank-uri": { ...REVISION, repositoryUri: "https://a b" },
  "empty-uri": { ...REVISION, repositoryUri: "" },
  "empty-id": { ...REVISION, revisionId: "" },
  "number-id": { ...REVISION, revisionId: 10 },
  "empty-branch": { ...REVISION, branch: "" }
} satisfies Readonly<Record<string, JsonValue>>

const CHANGE_LISTS: ContractCase = {
  name: "変更の一覧の誤り",
  files: {
    ...DIFF_FILES,
    "bad.json": changes({ folder: "before" }, { folder: "after" }, BAD_CHANGES),
    "repeated.json": changes({ folder: "before" }, { folder: "after" }, [
      { status: "deleted", before: "gone.c" },
      { status: "added", after: "copy.c" },
      { status: "modified", before: "main.c", after: "./copy.c" }
    ]),
    "unlisted.json": changes({ folder: "before" }, { folder: "after" }, [
      { status: "modified", before: "main.c", after: "missing.c" },
      { status: "deleted", before: "missing before.c" }
    ]),
    "extra.json": JSON.stringify({ before: { folder: "before" }, after: { folder: "after" }, changes: [], files: [] }),
    "no-changes.json": JSON.stringify({ $schema: "x", before: { folder: "before" }, after: { folder: "after" } }),
    ...Object.fromEntries(
      Object.entries(STATES).flatMap(([name, state]) => [
        [`before-${name}.json`, changes(state, { folder: "after" })],
        [`after-${name}.json`, changes({ folder: "before" }, state)]
      ])
    )
  },
  steps: [
    [1, "validate", ...diffArgs("bad.json")],
    [1, "validate", ...diffArgs("repeated.json")],
    [1, "validate", ...diffArgs("unlisted.json")],
    [1, "validate", ...diffArgs("extra.json")],
    [1, "validate", ...diffArgs("no-changes.json")],
    ...Object.keys(STATES).flatMap((name): ReadonlyArray<ExpectedStep> => [
      [1, "validate", ...diffArgs(`before-${name}.json`)],
      [1, "validate", ...diffArgs(`after-${name}.json`)]
    ])
  ]
}

const hunk = (path: string, ...body: ReadonlyArray<string>): string => lines("--- a", `+++ ${path}`, "@@ -0,0 +1 @@", ...body)

const PATCHES = {
  empty: [0, ""],
  prose: [0, "変更なし\n--- 区切り\n本文\n"],
  crlf: [0, "--- main.c\r\n+++ main.c\r\n@@ -2 +2 @@\r\n-two\r\n+TWO\r\n"],
  "no-final-newline": [0, "--- main.c\n+++ main.c\n@@ -2 +2 @@\n-two\n+TWO"],
  emoji: [1, hunk('"🙂\\303\\251\\t\\\\\\".c"', "+x")],
  prefix: [1, hunk("b/main.c", "+TWO")],
  absolute: [1, hunk("/main.c", "+TWO")],
  up: [1, hunk("../main.c", "+TWO")],
  "unclosed-quote": [1, hunk('"main.c', "+TWO")],
  "text-after-quote": [1, hunk('"main".c"', "+TWO")],
  "bad-escape": [1, hunk('"ma\\in.c"', "+TWO")],
  "short-octal": [1, hunk('"ma\\30.c"', "+TWO")],
  "not-utf8-path": [1, hunk('"\\377.c"', "+TWO")],
  "short-hunk": [1, lines("--- main.c", "+++ main.c", "@@ -1,2 +1,2 @@", " one")],
  "odd-line": [1, lines("--- main.c", "+++ main.c", "@@ -1,2 +1,2 @@", " one", "?two")],
  "too-many": [1, lines("--- main.c", "+++ main.c", "@@ -1 +0,0 @@", "+two")],
  "no-header": [1, lines("@@ -1 +1 @@", "-one", "+ONE", "@@ -9,2 +9 @@", "-x")],
  binary: [1, new Uint8Array([45, 0])],
  latin1: [1, new Uint8Array([45, 0xe9])]
} satisfies Readonly<Record<string, readonly [exitCode: 0 | 1, text: string | Uint8Array]>>

const PATCH_TEXTS: ContractCase = {
  name: "差分の読み取り",
  files: {
    ...DIFF_FILES,
    "folders.json": changes({ folder: "before" }, { folder: "after" }),
    "outside.json": findings(
      at("main.c", 1),
      at("main.c", 1, { endLine: 4 }),
      at("main.c", 1, { endLine: 13 }),
      at("main.c", 2, { endLine: 4, endColumn: 1 }),
      at("quiet.c", 1),
      at("gone.c", 1)
    ),
    ...Object.fromEntries(Object.entries(PATCHES).map(([name, [, text]]) => [`${name}.patch`, text]))
  },
  steps: [
    ...Object.entries(PATCHES).map(([name, [exitCode]]): ExpectedStep => [
      exitCode,
      "validate",
      "--diff",
      `${name}.patch`,
      "--changes",
      "folders.json"
    ]),
    [1, "validate", ...diffArgs("folders.json"), "--findings", "outside.json"]
  ]
}

const BYTE_ORDER_MARK = "\u{FEFF}"

const STALE_PATCHES = {
  "same-lines": [0, lines("--- main.c", "+++ main.c", "@@ -1,3 +1,4 @@", " one", "-two", "+TWO", "+two and a half", " three")],
  "removed-lines": [0, lines("--- main.c", "+++ main.c", "@@ -2 +2 @@", "-two", "+TWO", "@@ -10,2 +11 @@", " ten", "-")],
  "shifted-after": [1, lines("--- main.c", "+++ main.c", "@@ -2 +2 @@", "-two", "+TWO", "@@ -3 +3 @@", " three")],
  "changed-before": [0, lines("--- main.c", "+++ main.c", "@@ -1,2 +1,2 @@", " one", "-Two", "+TWO")],
  "second-hunk": [1, lines("--- main.c", "+++ main.c", "@@ -2 +2 @@", "-two", "+TWO", "@@ -40 +40 @@", "-x", "+y")],
  "line-zero": [1, lines("--- main.c", "+++ main.c", "@@ -2 +2 @@", "-two", "+TWO", "@@ -1 +0 @@", " one")],
  "huge-line": [1, lines("--- main.c", "+++ main.c", "@@ -2 +2 @@", "-two", "+TWO", "@@ -9 +99999999999999999999 @@", "-", "+x")]
} satisfies Readonly<Record<string, readonly [exitCode: 0 | 1, text: string]>>

const EXPANDED = "$Id: keywords.c 12 2026-12-24 user $ $Rev:: 12 $ $My_Kw2: 12-user $"

const KEYWORD_PATCHES = {
  contracted: [0, `${BYTE_ORDER_MARK}$Id$ $Rev::    $ $My_Kw2$ $5 and $6`],
  "other-keyword": [1, `${BYTE_ORDER_MARK}$Url$ $Rev::    $ $My_Kw2$ $5 and $6`],
  "other-text": [1, `${BYTE_ORDER_MARK}$Id$ $Rev::    $ $My_Kw2$ $5 and $7`]
} satisfies Readonly<Record<string, readonly [exitCode: 0 | 1, line: string]>>

const staleStep = (patch: string, exitCode: 0 | 1, findingsFile: string): ExpectedStep => [
  exitCode,
  "validate",
  "--diff",
  `${patch}.patch`,
  "--changes",
  "folders.json",
  "--findings",
  findingsFile
]

const STALE_FILES: ContractCase = {
  name: "差分を作った後に書き換わったファイル",
  files: {
    ...DIFF_FILES,
    "before/keywords.c": `${BYTE_ORDER_MARK}${EXPANDED} $5 and $6\r\nend\r\n`,
    "after/keywords.c": `${BYTE_ORDER_MARK}${EXPANDED} $5 and $6\r\nadded\r\nend\r\n`,
    "before/mac.c": "a\rb\nc\n",
    "after/mac.c": "a\rb\nC\n",
    "folders.json": changes({ folder: "before" }, { folder: "after" }, [
      MAIN_CHANGE,
      { status: "modified", before: "keywords.c", after: "keywords.c" },
      { status: "modified", before: "mac.c", after: "mac.c" },
      { status: "copied", before: "main.c", after: "copy.c" }
    ]),
    "main.json": findings(at("main.c", 2)),
    "keywords.json": findings(at("keywords.c", 2)),
    "mac.json": findings(at("mac.c", 2)),
    "two.json": findings(at("main.c", 2), at("copy.c", 1)),
    "mac.patch": lines("--- mac.c", "+++ mac.c", "@@ -1,2 +1,2 @@", " a\rb", "-c", "+C"),
    "two.patch": lines(
      "--- main.c",
      "+++ main.c",
      "@@ -2 +2 @@",
      "-two",
      "+two",
      "--- main.c",
      "+++ copy.c",
      "@@ -1 +1 @@",
      "-one",
      "+++ y"
    ),
    ...Object.fromEntries(Object.entries(STALE_PATCHES).map(([name, [, text]]) => [`${name}.patch`, text])),
    ...Object.fromEntries(
      Object.entries(KEYWORD_PATCHES).map(([name, [, line]]) => [
        `${name}.patch`,
        lines("--- keywords.c", "+++ keywords.c", "@@ -1,2 +1,3 @@", ` ${line}`, "+added", " end")
      ])
    )
  },
  steps: [
    ...Object.entries(STALE_PATCHES).map(([name, [exitCode]]) => staleStep(name, exitCode, "main.json")),
    ...Object.entries(KEYWORD_PATCHES).map(([name, [exitCode]]) => staleStep(name, exitCode, "keywords.json")),
    staleStep("mac", 1, "mac.json"),
    staleStep("two", 1, "two.json"),
    [0, "validate", "--diff", "two.patch", "--changes", "folders.json"],
    [1, "save", "--start-time", START, "--diff", "shifted-after.patch", "--changes", "folders.json", "--findings", "main.json"]
  ]
}

const UNDER_FILE = "rc/plain.md/deep"

const UNDER_FILES: ContractCase = {
  name: "途中がファイルのパス",
  files: {
    ...DIFF_FILES,
    "rc/plain.md": "本文だけ\n",
    "f.json": findings(),
    "criterion.json": ruled({ file: UNDER_FILE }),
    "absolute.json": ruled({ file: `${ROOT}/${UNDER_FILE}` }),
    "changes.json": changes({ folder: "before" }, { folder: "after" }, [{ status: "modified", before: "main.c/deep", after: "main.c" }]),
    "folders.json": changes({ folder: "before" }, { folder: "after" })
  },
  steps: [
    [1, "validate", "--target", UNDER_FILE],
    [1, "validate", "--target", `${UNDER_FILE}/er`],
    [1, "validate", "--findings", UNDER_FILE],
    [1, "validate", "--findings", `${ROOT}/${UNDER_FILE}/er`],
    [1, "validate", "--findings", "criterion.json"],
    [1, "validate", "--findings", "absolute.json"],
    [1, "validate", "--unfinished-criterion", UNDER_FILE],
    [1, "validate", "--diff", UNDER_FILE, "--changes", "folders.json"],
    [1, "validate", ...diffArgs(UNDER_FILE)],
    [1, "validate", ...diffArgs("changes.json")],
    [1, "save", "--target", "rc", "--findings", "f.json", "--history", UNDER_FILE],
    [1, "findings", "--result", UNDER_FILE],
    [1, "reply", "--result", UNDER_FILE, "--finding", "g", "--author", "a", "--message", "m"]
  ]
}

const MIXED_NAMES = {
  files: {
    ...SOURCES,
    "f.json": findings(at("src/a.c", 1)),
    "criterion.json": ruled({ file: `${OTHER_NAME_ROOT}/rc/naming.md` }, at("src/a.c", 1))
  },
  steps: [
    [0, "validate", "--target", OTHER_NAME_ROOT],
    [0, "validate", "--target", `${OTHER_NAME_ROOT}/src/a.c`, "--findings", `${OTHER_NAME_ROOT}/f.json`],
    [
      0,
      "save",
      "--start-time",
      START,
      "--target",
      `${OTHER_NAME_ROOT}/src`,
      "--findings",
      "criterion.json",
      "--history",
      `${OTHER_NAME_ROOT}/new/deep`
    ],
    [1, "validate", "--target", `${OTHER_NAME_ROOT}/missing`],
    ...["src/a.c.", "src/a.c ", "src./a.c", "src /missing"].map(
      (path) => [1, "validate", "--target", `${OTHER_NAME_ROOT}/${path}`] satisfies ExpectedStep
    ),
    [1, "validate", "--findings", `${OTHER_NAME_ROOT}/f.json.`, "--findings", `${OTHER_NAME_ROOT}/f.json `],
    [1, "validate", "--findings", `${OTHER_NAME_ROOT}/missing.json`, "--unfinished-criterion", `${OTHER_NAME_ROOT}/rc/missing.md`],
    [1, "validate", "--diff", `${OTHER_NAME_ROOT}/missing.patch`, "--changes", `${OTHER_NAME_ROOT}/missing.json`],
    [1, "save", "--target", "src", "--findings", "f.json", "--history", OTHER_NAME_ROOT],
    [1, "findings", "--result", `${OTHER_NAME_ROOT}/missing.sarif`],
    [1, "reply", "--result", `${OTHER_NAME_ROOT}/f.json`, "--finding", "g", "--author", "a", "--message", "m"]
  ]
} satisfies Pick<ContractCase, "files" | "steps">

export const shortNameCases = (linked: ContractCase): ReadonlyArray<ContractCase> => [
  { ...TARGETS, name: `短い名前の作業フォルダと、${TARGETS.name}`, naming: "short" },
  { ...UNDER_FILES, name: `短い名前の作業フォルダと、${UNDER_FILES.name}`, naming: "short" },
  { ...linked, name: `短い名前の作業フォルダと、${linked.name}`, naming: "short" },
  { ...MIXED_NAMES, name: "短い名前の作業フォルダと、長い名前の引数", naming: "short" },
  { ...MIXED_NAMES, name: "長い名前の作業フォルダと、短い名前の引数", naming: "long" }
]

export const CASES: ReadonlyArray<ContractCase> = [
  ARGUMENTS,
  TARGETS,
  SAVE_OPTIONS,
  CRITERIA,
  CRITERION_PATHS,
  FINDINGS,
  JSON_TEXTS,
  DIFFS,
  CHANGE_LISTS,
  PATCH_TEXTS,
  STALE_FILES,
  UNDER_FILES
]
