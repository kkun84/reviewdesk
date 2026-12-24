import { describe, expect, it } from "vitest"
import { differingLine, parsePatch } from "./patch.ts"

const GIT_PATCH = [
  "diff --git added.txt added.txt",
  "new file mode 100644",
  "index 0000000..8ba3a16",
  "--- /dev/null",
  "+++ added.txt",
  "@@ -0,0 +1 @@",
  "+n",
  "diff --git bin.dat bin.dat",
  "index bdc955b..8835708 100644",
  "Binary files bin.dat and bin.dat differ",
  "diff --git d.txt d.txt",
  "deleted file mode 100644",
  "index abaddc0..0000000",
  "--- d.txt",
  "+++ /dev/null",
  "@@ -1 +0,0 @@",
  "-del",
  "diff --git empty.txt empty.txt",
  "new file mode 100644",
  "index 0000000..e69de29",
  "diff --git m.txt m.txt",
  "old mode 100644",
  "new mode 100755",
  "index 9405325..91ac79b",
  "--- m.txt",
  "+++ m.txt",
  "@@ -1,5 +1,6 @@",
  " a",
  "-b",
  "+B",
  " c",
  " d",
  " e",
  "+f",
  "diff --git old.c renamed.c",
  "similarity index 75%",
  "rename from old.c",
  "rename to renamed.c",
  "index b2f931a..b80f223 100644",
  "--- old.c",
  "+++ renamed.c",
  "@@ -1,5 +1,5 @@",
  " one",
  " two",
  "-three",
  "+THREE",
  " four",
  " five",
  "diff --git sp ace.txt sp ace.txt",
  "index a6d35c7..ea8bf77 100644",
  "--- sp ace.txt\t",
  "+++ sp ace.txt\t",
  "@@ -3,4 +3,3 @@ y",
  " z",
  " w",
  " q",
  "-r",
  'diff --git "\\346\\227\\245\\346\\234\\254.txt" "\\346\\227\\245\\346\\234\\254.txt"',
  "index f2435a2..c408b52 100644",
  '--- "\\346\\227\\245\\346\\234\\254.txt"',
  '+++ "\\346\\227\\245\\346\\234\\254.txt"',
  "@@ -1 +1 @@",
  "-あ",
  "+い",
  ""
].join("\n")

const SVN_PATCH = [
  "Index: added.txt",
  "===================================================================",
  "--- added.txt\t(revision 4)",
  "+++ added.txt\t(working copy)",
  "",
  "Property changes on: added.txt",
  "___________________________________________________________________",
  "Added: svn:eol-style",
  "## -0,0 +1 ##",
  "+native",
  "\\ No newline at end of property",
  "Index: new.c",
  "===================================================================",
  "--- new.c\t(revision 4)",
  "+++ new.c\t(nonexistent)",
  "@@ -1,2 +0,0 @@",
  "-one",
  "-TWO",
  "Index: sub/m.txt",
  "===================================================================",
  "--- sub/m.txt\t(revision 4)",
  "+++ sub/m.txt\t(working copy)",
  "@@ -1,4 +1,4 @@",
  " a",
  " B",
  "-c",
  "+C",
  " d",
  ""
].join("\n")

const changedOf = (text: string) => {
  const parsed = parsePatch(text)

  return parsed.ok ? Object.fromEntries(parsed.changed) : parsed.errors
}

const pairsOf = (text: string) => {
  const parsed = parsePatch(text)

  return parsed.ok ? parsed.files.map(({ before, after }) => [before, after]) : parsed.errors
}

describe("parsePatch", () => {
  it("git diff --no-prefixから、変更後のファイルごとに追加か変更をした行を求める", () => {
    expect(changedOf(GIT_PATCH)).toStrictEqual({
      "added.txt": [1],
      "m.txt": [2, 6],
      "renamed.c": [3],
      "日本.txt": [1]
    })
  })

  it("素のsvn diffの見出しとプロパティの変更を読み飛ばし、削除だけのファイルは挙げない", () => {
    expect(changedOf(SVN_PATCH)).toStrictEqual({ "sub/m.txt": [3] })
  })

  it("追加した行の無いファイルも含めて、差分に出たファイルの変更前と変更後のパスを並べる", () => {
    expect(pairsOf(GIT_PATCH)).toStrictEqual([
      [null, "added.txt"],
      ["d.txt", null],
      ["m.txt", "m.txt"],
      ["old.c", "renamed.c"],
      ["sp ace.txt", "sp ace.txt"],
      ["日本.txt", "日本.txt"]
    ])
    expect(pairsOf(SVN_PATCH)).toStrictEqual([
      ["added.txt", "added.txt"],
      ["new.c", "new.c"],
      ["sub/m.txt", "sub/m.txt"]
    ])
    expect(pairsOf("--- /dev/null\n+++ /dev/null\n")).toStrictEqual([])
  })

  it("シンボリックリンクとサブモジュールは、差分に出たファイルに含めない", () => {
    const sections = [
      ["deleted file mode 120000", "index 1111111..0000000", "--- link", "+++ /dev/null", "@@ -1 +0,0 @@", "-../outside"],
      ["new file mode 160000", "index 0000000..1111111", "--- /dev/null", "+++ sub", "@@ -0,0 +1 @@", "+Subproject commit 1"],
      ["index 1111111..2222222 160000", "--- sub", "+++ sub", "@@ -1 +1 @@", "-Subproject commit 1", "+Subproject commit 2"],
      ["index 1111111..2222222 100644", "--- a.c", "+++ a.c", "@@ -1 +1 @@", "-index 1..2 120000", "+index 1..2 160000"],
      ["# new file mode 120000", "new file mode 1200000", "--- b.c", "+++ b.c", "@@ -1 +1 @@", "-a", "+b"]
    ]

    expect(pairsOf(sections.flat().join("\n"))).toStrictEqual([
      ["a.c", "a.c"],
      ["b.c", "b.c"]
    ])
  })

  it("行数の省略、改行の無い行、CRLF、1つのファイルの複数のハンクを読み、行を昇順に並べる", () => {
    const patch = [
      "見出しの前の行 @@ -1 +1 @@",
      "--- a.c\r",
      "+++ a.c\r",
      "@@ -10,10 +20,11 @@\r",
      ...Array.from({ length: 9 }, () => " p\r"),
      "\r",
      "+q",
      "@@ -1 +1 @@\r",
      "-x",
      "\\ No newline at end of file",
      "+y\r",
      "\\ No newline at end of file"
    ].join("\n")

    expect(changedOf(patch)).toStrictEqual({ "a.c": [1, 30] })
  })
})

describe("parsePatchが拒む差分", () => {
  it("見出しの前のハンクは、行番号とともに拒む", () => {
    expect(changedOf("@@ -1 +1 @@\n-a\n+b\n")).toStrictEqual(["1行目: ハンクの前に、---と+++の行がありません"])
    expect(changedOf("--- x\nfoo\n@@ -1 +1 @@\n-a\n+b\n")).toStrictEqual(["3行目: ハンクの前に、---と+++の行がありません"])
    expect(changedOf("Index: x\n+++ x\n@@ -1 +1 @@\n-a\n+b\n")).toStrictEqual(["3行目: ハンクの前に、---と+++の行がありません"])
  })

  it.each([
    ["@@ -1 +1 @@", "-a\n-b\n+c"],
    ["@@ -1 +1 @@", "+a\n+b\n-c"],
    ["@@ -1 +1,2 @@", " a\n b"],
    ["@@ -1,2 +1 @@", " a\n b"],
    ["@@ -1,2 +1,2 @@", "-a\n+b"]
  ])("行数がヘッダーの指定と違うハンクは、行番号とともに拒む(%s)", (header, body) => {
    expect(changedOf(`--- a.c\n+++ a.c\n${header}\n${body}\n`)).toStrictEqual([
      "3行目: ハンクの行数がヘッダーの指定より少ないか、+、-、空白以外で始まる行が含まれています"
    ])
  })

  it("外を指すパスと読めないパスは、行番号とともに全て挙げる", () => {
    expect(changedOf('--- /x.c\n+++ /x.c\n@@ -1 +1 @@\n-a\n+b\n--- q\n+++ "q\\9"\n')).toStrictEqual([
      "1行目: 変更前のファイルが、状態のフォルダからの相対パスではありません(/x.c)",
      "2行目: 変更後のファイルが、状態のフォルダからの相対パスではありません(/x.c)",
      "7行目: 読めないエスケープです(\\9)"
    ])
  })
})

const differencesOf = (patch: ReadonlyArray<string>, before: string, after: string) => {
  const parsed = parsePatch(["--- a.c", "+++ a.c", ...patch].join("\n"))

  if (!parsed.ok) return parsed.errors

  return parsed.files.map(({ blocks }) => [differingLine(blocks.before, before), differingLine(blocks.after, after)])
}

describe("differingLine", () => {
  const HUNKS = ["@@ -2,2 +2,3 @@", " b", "-c", "+C", "+D", "@@ -9 +10 @@", "-i", "+I"]
  const BEFORE = "a\nb\nc\nd\ne\nf\ng\nh\ni\n"
  const AFTER = "a\nb\nC\nD\nd\ne\nf\ng\nh\nI\n"

  it("前後のファイルが差分のとおりなら、違う行は無い", () => {
    expect(differencesOf(HUNKS, BEFORE, AFTER)).toStrictEqual([[undefined, undefined]])
  })

  it("前後のファイルごとに、文脈の行も含めて、差分と最初に違う行を返す", () => {
    expect(differencesOf(HUNKS, AFTER, BEFORE)).toStrictEqual([[3, 3]])
    expect(differencesOf(HUNKS, BEFORE.replace("i", "j"), `x\n${AFTER}`)).toStrictEqual([[9, 2]])
  })

  it("差分の行がファイルの終わりより後か、0行目にあれば、違う行とする", () => {
    expect(differencesOf(HUNKS, "a\nb\nc\n", "a\nb")).toStrictEqual([[9, 3]])
    expect(differencesOf(["@@ -0,0 +0 @@", "+x"], "", "x\n")).toStrictEqual([[undefined, 0]])
  })

  it("改行コード、BOM、SVNかGitが展開したキーワードの中身は、違いとしない", () => {
    const hunk = ["@@ -1,2 +1,2 @@", "-\u{FEFF}$Id$ x", " $Rev:: 4  $", "+\u{FEFF}$Id$ y"]

    expect(differencesOf(hunk, "$Id: a.c 12 suzuki $ x\r\n$Rev$\r\n", "$Rev: 5 $\n$Id: a.c $ y\n")).toStrictEqual([[undefined, undefined]])
    expect(differencesOf(hunk, "$Url: a.c $ x\n$Rev$\n", "$Rev: 5 $\n$Id: a.c $ z\n")).toStrictEqual([[1, 2]])
    expect(differencesOf(["@@ -1 +1 @@", "-a", "+a\u{FEFF}"], "\u{FEFF}a", "a")).toStrictEqual([[undefined, 1]])
    expect(differencesOf(["@@ -1 +1 @@", "-$5 and $6", "+$5 and $6"], "$7 and $6", "$5 and $6")).toStrictEqual([[1, undefined]])
  })
})

describe("parsePatchの引用符で囲んだパス", () => {
  it("Gitが引用符で囲んだパスの、八進数と1文字のエスケープを戻す", () => {
    expect(changedOf('--- "a\\tb\\"c\\\\d\\303\\251.c"\n+++ "a\\tb\\"c\\\\d\\303\\251.c"\n@@ -1 +1 @@\n-x\n+y\n')).toStrictEqual({
      'a\tb"c/dé.c': [1]
    })
    expect(changedOf('--- "q"\n+++ "q\n')).toStrictEqual(["2行目: 引用符が閉じていません"])
    expect(changedOf('--- "q"\n+++ "a"b"\n')).toStrictEqual(["2行目: 引用符の後に文字があります"])
  })

  it("八進数のエスケープと絵文字が混ざるパスを読み、UTF-8にならない八進数は拒む", () => {
    expect(changedOf('--- "🙂\\303\\251.c"\n+++ "🙂\\303\\251.c"\n@@ -1 +1 @@\n-x\n+y\n')).toStrictEqual({ "🙂é.c": [1] })
    expect(changedOf('--- x.c\n+++ "\\377.c"\n@@ -1 +1 @@\n-x\n+y\n')).toHaveLength(1)
  })

  it("引用符で囲んだパスの後のタブからは読まず、制御文字のエスケープも戻す", () => {
    expect(changedOf('--- x\n+++ "\\303\\251\\a\\b\\n\\v\\f\\r.c"\t(working copy)\n@@ -0,0 +1 @@\n+y\n')).toStrictEqual({
      "é\u0007\b\n\u000B\f\r.c": [1]
    })
  })
})
