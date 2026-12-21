import { diffArrays } from "diff"
import * as fc from "fast-check"
import { describe, expect, it } from "vitest"
import { anchorIn, createAnchor } from "./anchor.ts"

const SNAPSHOT = ["a", "b", "c", "d", "e"].join("\n")

const keptCountByDiff = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): number => {
  let count = 0

  for (const change of diffArrays([...before], [...after])) {
    if (!change.added && !change.removed) count += change.value.length
  }

  return count
}

const matchedAfterLines = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): ReadonlyArray<number> => {
  const matcher = createAnchor(before.join("\n"), after.join("\n"))
  const matched: Array<number> = []

  for (let line = 1; line <= before.length; line += 1) {
    const anchor = matcher.anchor(line, line)

    if (anchor.kind === "current") {
      matched.push(anchor.startLine)
    }
  }

  return matched
}

const isValidLcs = (before: ReadonlyArray<string>, after: ReadonlyArray<string>): boolean => {
  const matcher = createAnchor(before.join("\n"), after.join("\n"))
  let previousAfter = 0
  let count = 0

  for (let line = 1; line <= before.length; line += 1) {
    const anchor = matcher.anchor(line, line)

    if (anchor.kind !== "current") continue

    if (anchor.startLine !== anchor.endLine || anchor.startLine <= previousAfter || after[anchor.startLine - 1] !== before[line - 1]) {
      return false
    }

    previousAfter = anchor.startLine
    count += 1
  }

  return count === keptCountByDiff(before, after)
}

const MISSING_FILE: string | undefined = undefined

describe("anchorIn", () => {
  it("指摘の行がそのまま残っていれば、今の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, SNAPSHOT, 2, 3)).toStrictEqual({ kind: "current", startLine: 2, endLine: 3 })
  })

  it("前に行が足されてずれただけなら、ずれた先の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["x", "y", "a", "b", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({
      kind: "current",
      startLine: 4,
      endLine: 5
    })
  })

  it("前の行が消されてずれただけなら、ずれた先の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["c", "d", "e"].join("\n"), 3, 4)).toStrictEqual({ kind: "current", startLine: 1, endLine: 2 })
  })

  it("指摘の範囲の外が変わっても、範囲の行が同じなら今の行番号を返す", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "c", "D", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "current", startLine: 2, endLine: 3 })
  })

  it("範囲の行が1行でも変わったら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "C", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(SNAPSHOT, ["a", "B", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("範囲の行が消えたら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("範囲の行の間に行が足されたら、古い指摘にする", () => {
    expect(anchorIn(SNAPSHOT, ["a", "b", "x", "c", "d", "e"].join("\n"), 2, 3)).toStrictEqual({ kind: "outdated" })
  })

  it("改行の書き方の違いは、変更として扱わない", () => {
    expect(anchorIn(SNAPSHOT, SNAPSHOT.replaceAll("\n", "\r\n"), 4, 4)).toStrictEqual({ kind: "current", startLine: 4, endLine: 4 })
  })

  it("同じ文でもCRLFやCRの行数を数え、範囲外の行は古い指摘にする", () => {
    const crlf = "a\r\nb\r\nc"
    const cr = "a\r\rc"
    const mixed = "a\r\nb\nc\rd"

    expect(anchorIn(crlf, crlf, 1, 3)).toStrictEqual({ kind: "current", startLine: 1, endLine: 3 })
    expect(anchorIn(crlf, crlf, 4, 4)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(cr, cr, 3, 3)).toStrictEqual({ kind: "current", startLine: 3, endLine: 3 })
    expect(anchorIn(cr, cr, 4, 4)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(mixed, mixed, 4, 4)).toStrictEqual({ kind: "current", startLine: 4, endLine: 4 })
    expect(anchorIn(SNAPSHOT, SNAPSHOT, 0, 1)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(SNAPSHOT, SNAPSHOT, 1, 6)).toStrictEqual({ kind: "outdated" })
  })

  it("今のファイルが無ければ、ファイルが消えたとする", () => {
    expect(anchorIn(SNAPSHOT, undefined, 2, 3)).toStrictEqual({ kind: "deleted" })
  })

  it("前後と途中の複数箇所が変わったファイルでも、残った行の今の行番号を返す", () => {
    const before = ["h1", "a", "b", "x", "c", "d", "y", "e", "f", "t1"].join("\n")
    const afterOdd = ["H1", "a", "ins1", "b", "c", "d", "e", "ins2", "f", "ins3", "T1"].join("\n")
    const afterEven = ["H1", "a", "ins1", "b", "c", "d", "e", "f", "T1", "extra"].join("\n")

    expect(anchorIn(before, afterOdd, 5, 6)).toStrictEqual({ kind: "current", startLine: 5, endLine: 6 })
    expect(anchorIn(before, afterOdd, 4, 4)).toStrictEqual({ kind: "outdated" })
    expect(anchorIn(before, afterEven, 5, 6)).toStrictEqual({ kind: "current", startLine: 5, endLine: 6 })
    expect(anchorIn(before, afterEven, 8, 9)).toStrictEqual({ kind: "current", startLine: 7, endLine: 8 })
  })

  it("同じ処理を含む関数が後ろに足されても、元の関数の行に対応付ける", () => {
    const before = ["function f() {", "  work();", "}"].join("\n")
    const after = ["function f() {", "  prepare();", "  work();", "}", "function g() {", "  work();", "}"].join("\n")

    expect(anchorIn(before, after, 2, 2)).toStrictEqual({ kind: "current", startLine: 3, endLine: 3 })
  })

  it("同じ行が何度も現れて位置が入れ替わっても、最長の共通行の数で対応付ける", () => {
    const linePool = fc.constantFrom("a", "b", "c", "d", "e", "f")

    fc.assert(
      fc.property(
        fc.array(linePool, { minLength: 1, maxLength: 14 }),
        fc.array(linePool, { minLength: 1, maxLength: 14 }),
        (before, after) => {
          expect(isValidLcs(before, after)).toBe(true)
          expect(matchedAfterLines(before, after)).toHaveLength(keptCountByDiff(before, after))
        }
      ),
      { numRuns: 150, seed: 77 }
    )
  })
})

describe("createAnchor", () => {
  it("同じスナップショットと今のファイルから、複数の指摘と行の配列を返せる", () => {
    const same = createAnchor(SNAPSHOT, SNAPSHOT)
    expect(same.snapshotLines()).toStrictEqual(["a", "b", "c", "d", "e"])
    expect(same.currentLines()).toStrictEqual(["a", "b", "c", "d", "e"])
    expect(same.anchor(2, 3)).toStrictEqual({ kind: "current", startLine: 2, endLine: 3 })

    const deleted = createAnchor(SNAPSHOT, MISSING_FILE)
    expect(deleted.currentLines()).toBeUndefined()
    expect(deleted.anchor(1, 1)).toStrictEqual({ kind: "deleted" })
  })

  it("途中の行を書き換えた後に下の行が入れ替わっても、変更していない先頭と途中の行に対応付ける", () => {
    const before = ["keep1", "old2", "mid1", "mid2", "x", "y"].join("\n")
    const after = ["keep1", "new2", "mid1", "mid2", "y", "x"].join("\n")
    const matcher = createAnchor(before, after)

    expect(matcher.anchor(1, 1)).toStrictEqual({ kind: "current", startLine: 1, endLine: 1 })
    expect(matcher.anchor(3, 4)).toStrictEqual({ kind: "current", startLine: 3, endLine: 4 })
    expect(matcher.anchor(6, 6)).toStrictEqual({ kind: "current", startLine: 5, endLine: 5 })
  })

  it("同じ行が大きく入れ替わって探索の上限を超える時は、確定した先頭の行を残して残りを古い指摘にする", () => {
    const lines = Array.from({ length: 600 }, (_, i) => `line_${i}`)
    const matcher = createAnchor(lines.join("\n"), lines.toReversed().join("\n"))

    expect(lines.every((_, i) => matcher.anchor(i + 1, i + 1).kind === "outdated")).toBe(true)

    const withPrefix = createAnchor(["keep", ...lines].join("\n"), ["keep", ...lines.toReversed()].join("\n"))

    expect(withPrefix.anchor(1, 1)).toStrictEqual({ kind: "current", startLine: 1, endLine: 1 })
    expect(withPrefix.anchor(2, 2)).toStrictEqual({ kind: "outdated" })
  })
})
