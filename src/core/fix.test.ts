import { differs, pass, violation } from "@tanstack/oracles"
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { observeOutcome, oracleProperty } from "../layers/test/oracles.ts"
import { applyReplacement, currentReplacement, fixAnchor, fixDiff, linesOfReplacement, offsetsOf, replaceLines } from "./fix.ts"
import type { Region } from "./review-run.ts"

const SOURCE_LINES = ["int a = 1;", "", "  return a; {0}", "é 🙂 日本語"]
const FIX_LINES: ReadonlyArray<ReadonlyArray<string>> = [[], [""], ["int b = 2;"], ["if (a) {", "  b();", "}"], ["🙂"]]

interface RawEdit {
  readonly source: ReadonlyArray<number>
  readonly lineBreak: "\n" | "\r\n"
  readonly finalLineBreak: boolean
  readonly start: number
  readonly length: number
  readonly fix: number
}

interface Edit {
  readonly lines: ReadonlyArray<string>
  readonly lineBreak: string
  readonly finalLineBreak: boolean
  readonly span: { readonly startLine: number; readonly endLine: number }
  readonly fix: ReadonlyArray<string>
}

const rawEdit: fc.Arbitrary<RawEdit> = fc.record({
  source: fc.array(fc.nat(SOURCE_LINES.length - 1), { minLength: 1, maxLength: 6 }),
  lineBreak: fc.constantFrom("\n", "\r\n"),
  finalLineBreak: fc.boolean(),
  start: fc.nat(10),
  length: fc.nat(3),
  fix: fc.nat(FIX_LINES.length - 1)
})

const toEdit = (raw: RawEdit): Edit => {
  const lines = raw.source.map((at) => SOURCE_LINES[at] ?? "")
  const startLine = (raw.start % lines.length) + 1

  return {
    lines,
    lineBreak: raw.lineBreak,
    finalLineBreak: raw.finalLineBreak,
    span: { startLine, endLine: Math.min(lines.length, startLine + raw.length) },
    fix: FIX_LINES[raw.fix] ?? []
  }
}

const textOf = (lines: ReadonlyArray<string>, lineBreak: string, finalLineBreak: boolean): string =>
  lines.join(lineBreak) + (finalLineBreak && lines.length > 0 ? lineBreak : "")

const textOfEdit = (edit: Edit): string => textOf(edit.lines, edit.lineBreak, edit.finalLineBreak)

const expectedText = (edit: Edit): string => {
  const { startLine, endLine } = edit.span
  const lines = [...edit.lines.slice(0, startLine - 1), ...edit.fix, ...edit.lines.slice(endLine)]
  const hasLineBreak = edit.lines.length > 1 || edit.finalLineBreak

  return textOf(lines, hasLineBreak ? edit.lineBreak : "\n", edit.finalLineBreak)
}

oracleProperty(
  {
    id: "fix/apply",
    law: {
      statement: "修正案の置き換えをSARIFの規則どおりに適用すると、指摘の行だけが修正案の行に変わる",
      authority: "SARIF 2.1.0 §3.57 replacementと§3.30 region、docs/review-run-format.md「修正案」",
      limits: "改行は1つのファイルで1種類だけの場合を確かめる。改行の無いファイルでは、修正案の行をLFでつなぐ"
    },
    owns: ["src/core/fix.ts#replaceLines", "src/core/fix.ts#applyReplacement"],
    histories: {
      arbitrary: rawEdit,
      runs: 300,
      fixedSeeds: [41],
      states: ["deletion", "last-line", "crlf"],
      constructed: [
        {
          name: "最後の行を消す",
          enters: ["deletion", "last-line"],
          build: (raw) => ({ ...raw, source: [0, 1, 2], finalLineBreak: false, start: 2, length: 0, fix: 0 })
        },
        {
          name: "CRLFの行を置き換える",
          enters: ["crlf"],
          build: (raw) => ({ ...raw, source: [0, 2, 3], lineBreak: "\r\n" as const, start: 1, length: 1, fix: 3 })
        }
      ]
    },
    resolve: toEdit,
    model: expectedText,
    driver: (edit, observe) => {
      if (edit.fix.length === 0) observe("reach", "deletion")

      if (edit.span.endLine === edit.lines.length) observe("reach", "last-line")

      if (edit.lineBreak === "\r\n") observe("reach", "crlf")

      const text = textOfEdit(edit)
      observeOutcome(observe, "applied", () => applyReplacement(text, replaceLines(text, edit.span, edit.fix)))
    },
    check: (_edit, observations, expected) => {
      const applied = observations.find((entry) => entry.checkpoint === "applied")?.value

      if (applied === undefined) {
        return violation("applied", "適用した結果がありません", "apply")
      }

      return differs("applied", "apply", applied, expected) ?? pass
    }
  },
  [
    {
      name: "行を消したのに改行を残した答え",
      law: "apply",
      history: { constructed: "最後の行を消す" },
      corrupt: (trace, edit) =>
        trace.map((entry) => (entry.checkpoint === "applied" ? { ...entry, value: `${expectedText(edit)}\n` } : entry))
    }
  ]
)

oracleProperty(
  {
    id: "fix/round-trip",
    law: {
      statement: "書いた置き換えを読み直すと、元の修正案の行に戻る",
      authority: "docs/review-run-format.md「修正案」",
      limits: "空の1行への置き換えが、ファイル全体を消す置き換えと同じになる場合を除く"
    },
    owns: ["src/core/fix.ts#replaceLines", "src/core/fix.ts#linesOfReplacement"],
    histories: {
      arbitrary: rawEdit.filter((raw) => !(raw.fix === 1 && !raw.finalLineBreak)),
      runs: 300,
      fixedSeeds: [42],
      states: ["deletion"],
      constructed: [
        {
          name: "途中の行を消す",
          enters: ["deletion"],
          build: (raw) => ({ ...raw, source: [0, 1, 2], finalLineBreak: true, start: 1, length: 0, fix: 0 })
        }
      ]
    },
    resolve: toEdit,
    model: (edit) => edit.fix,
    driver: (edit, observe) => {
      if (edit.fix.length === 0) observe("reach", "deletion")

      const text = textOfEdit(edit)
      observeOutcome(observe, "read", () => linesOfReplacement(text, edit.span, replaceLines(text, edit.span, edit.fix)))
    },
    check: (_edit, observations, expected) => {
      const read = observations.find((entry) => entry.checkpoint === "read")?.value

      if (read === undefined) {
        return violation("read", "読み直した結果がありません", "round trip")
      }

      return differs("read", "round trip", read, expected) ?? pass
    }
  },
  [
    {
      name: "消す修正案を空の1行と読んだ答え",
      law: "round trip",
      history: { constructed: "途中の行を消す" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "read" ? { ...entry, value: [""] } : entry))
    }
  ]
)

describe("replaceLines", () => {
  const TEXT = "a\nb\nc\n"

  it("行を置き換える時は、列を書かずに行の範囲を置き換える", () => {
    expect(replaceLines(TEXT, { startLine: 2, endLine: 3 }, ["x", "y", "z"])).toStrictEqual({
      deletedRegion: { startLine: 2, endLine: 3 },
      insertedContent: "x\ny\nz"
    })
  })

  it("1行だけを置き換える時は、終了行を書かない", () => {
    expect(replaceLines(TEXT, { startLine: 2, endLine: 2 }, ["x"]).deletedRegion).toStrictEqual({ startLine: 2 })
  })

  it("行を消す時は、次の行の1列目までを消して改行も消す", () => {
    expect(replaceLines(TEXT, { startLine: 2, endLine: 2 }, [])).toStrictEqual({
      deletedRegion: { startLine: 2, startColumn: 1, endLine: 3, endColumn: 1 },
      insertedContent: ""
    })
  })

  it("最後の行を消す時に次の行が無ければ、前の行の末尾から消す", () => {
    expect(replaceLines("a\nb\nc", { startLine: 3, endLine: 3 }, [])).toStrictEqual({
      deletedRegion: { startLine: 2, startColumn: 2, endLine: 3, endColumn: 2 },
      insertedContent: ""
    })
  })

  it("ファイルに無い行を消す時は、行の範囲をそのまま書く", () => {
    expect(replaceLines("a\nb", { startLine: 3, endLine: 3 }, [])).toStrictEqual({ deletedRegion: { startLine: 3 }, insertedContent: "" })
  })

  it("改行はスナップショットの最初の改行と同じものを使う", () => {
    expect(replaceLines("a\r\nb\r\n", { startLine: 1, endLine: 1 }, ["x", "y"]).insertedContent).toBe("x\r\ny")
  })
})

describe("offsetsOf", () => {
  it("列を書かない範囲は、開始行の先頭から終了行の改行の前まで", () => {
    expect(offsetsOf("ab\ncd\nef", { startLine: 2 })).toStrictEqual({ start: 3, end: 5 })
  })

  it("列はUTF-16のコード単位で数える", () => {
    expect(offsetsOf("🙂x\n", { startLine: 1, startColumn: 3, endColumn: 4 })).toStrictEqual({ start: 2, end: 3 })
  })

  it("ファイルに無い行や、行の長さを超える列は位置にならない", () => {
    expect(offsetsOf("a\nb", { startLine: 3 })).toBeUndefined()
    expect(offsetsOf("a\nb", { startLine: 5, endLine: 1 })).toBeUndefined()
    expect(offsetsOf("a\nb", { startLine: 1, startColumn: 3 })).toBeUndefined()
    expect(offsetsOf("ab\ncd", { startLine: 2, startColumn: 4 })).toBeUndefined()
    expect(offsetsOf("ab\ncd", { startLine: 1, endLine: 2, endColumn: 4 })).toBeUndefined()
  })

  it("終わりが始まりより前の範囲は位置にならない", () => {
    expect(offsetsOf("ab\ncd", { startLine: 2, endLine: 1 })).toBeUndefined()
  })
})

describe("applyReplacement", () => {
  it("ファイルに無い範囲の置き換えは適用できない", () => {
    expect(applyReplacement("a\nb", { deletedRegion: { startLine: 3 }, insertedContent: "x" })).toBeUndefined()
  })
})

const deleting = (deletedRegion: Region) =>
  linesOfReplacement("a\nb\nc\n", { startLine: 1, endLine: 1 }, { deletedRegion, insertedContent: "" })

describe("linesOfReplacement", () => {
  const TEXT = "a\nb\nc\n"

  it("指摘の行を置き換える形でなければ読まない", () => {
    expect(
      linesOfReplacement(TEXT, { startLine: 2, endLine: 2 }, { deletedRegion: { startLine: 1 }, insertedContent: "x" })
    ).toBeUndefined()
    expect(
      linesOfReplacement(TEXT, { startLine: 2, endLine: 2 }, { deletedRegion: { startLine: 2, startColumn: 1 }, insertedContent: "x" })
    ).toBeUndefined()
  })

  it("消す行の数や列が指摘の行と違う削除は読まない", () => {
    expect(deleting({ startLine: 1, startColumn: 1, endLine: 2, endColumn: 1 })).toStrictEqual([])
    expect(deleting({ startLine: 1, startColumn: 1, endLine: 3, endColumn: 1 })).toBeUndefined()
    expect(deleting({ startLine: 1, startColumn: 1, endLine: 2, endColumn: 2 })).toBeUndefined()
  })

  it("スナップショットと違う改行で書いた置き換えは読まない", () => {
    expect(
      linesOfReplacement(TEXT, { startLine: 1, endLine: 1 }, { deletedRegion: { startLine: 1 }, insertedContent: "x\r\ny" })
    ).toBeUndefined()
  })
})

describe("fixDiff", () => {
  it("指摘の行を-で、修正案の行を+で並べる", () => {
    expect(fixDiff("a\nb\nc\n", { startLine: 2, endLine: 3 }, { description: "d", lines: ["x"] })).toStrictEqual(["-b", "-c", "+x"])
  })

  it("行を消す修正案は-の行だけになる", () => {
    expect(fixDiff("a\r\nb\r\n", { startLine: 1, endLine: 1 }, { description: "d", lines: [] })).toStrictEqual(["-a"])
  })
})

describe("currentReplacement", () => {
  const FIX = { description: "d", lines: ["x"] }

  it("指摘の行がずれただけなら、今のファイルのずれた先の行を置き換える", () => {
    expect(currentReplacement("a\nb\n", { startLine: 2, endLine: 2 }, FIX, "z\r\na\r\nb\r\n")).toStrictEqual({
      deletedRegion: { startLine: 3 },
      insertedContent: "x"
    })
  })

  it("指摘の行が変わっていれば、置き換えない", () => {
    expect(currentReplacement("a\nb\n", { startLine: 2, endLine: 2 }, FIX, "a\nB\n")).toBeUndefined()
  })
})

describe("fixAnchor", () => {
  const GUARD = { description: "d", lines: ["  if (x) return;", "  foo();"] }
  const SNAPSHOT = "f() {\n  foo();\n}\n"
  const APPLIED = "f() {\n  if (x) return;\n  foo();\n}\n"

  it("指摘の行を残して行を足す修正案を適用した後は、古い指摘にし、もう一度は適用しない", () => {
    expect(fixAnchor(SNAPSHOT, APPLIED, { startLine: 2, endLine: 2 }, GUARD)).toStrictEqual({ kind: "outdated" })
    expect(currentReplacement(SNAPSHOT, { startLine: 2, endLine: 2 }, GUARD, APPLIED)).toBeUndefined()
  })

  it("修正案の後ろの行に指摘の行がある形で適用した後も、古い指摘にする", () => {
    const after = { description: "d", lines: ["  foo();", "  bar();"] }

    expect(fixAnchor(SNAPSHOT, "f() {\n  foo();\n  bar();\n}\n", { startLine: 2, endLine: 2 }, after)).toStrictEqual({ kind: "outdated" })
  })

  it("適用する前は今の行の位置を返す", () => {
    expect(fixAnchor(SNAPSHOT, `// x\n${SNAPSHOT}`, { startLine: 2, endLine: 2 }, GUARD)).toStrictEqual({
      kind: "current",
      startLine: 3,
      endLine: 3
    })
  })

  it("修正案の行が指摘の行と同じなら、適用した後とはみなさない", () => {
    expect(fixAnchor(SNAPSHOT, SNAPSHOT, { startLine: 2, endLine: 2 }, { description: "d", lines: ["  foo();"] })).toStrictEqual({
      kind: "current",
      startLine: 2,
      endLine: 2
    })
  })

  it("修正案の無い指摘と消えたファイルは、行の対応だけで決める", () => {
    expect(fixAnchor(SNAPSHOT, APPLIED, { startLine: 2, endLine: 2 })).toStrictEqual({ kind: "current", startLine: 3, endLine: 3 })
    expect(fixAnchor(SNAPSHOT, undefined, { startLine: 2, endLine: 2 }, GUARD)).toStrictEqual({ kind: "deleted" })
  })
})
