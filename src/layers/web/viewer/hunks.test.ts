import { describe, expect, it } from "vitest"
import { diffRows } from "./diff-rows.ts"
import { expand, hunkHeader, hunkItems, type HunkItem, type Reveal } from "./hunks.ts"

const lines = (count: number, prefix = "line"): ReadonlyArray<string> => Array.from({ length: count }, (_, at) => `${prefix} ${at + 1}`)

const outline = (items: ReadonlyArray<HunkItem>): ReadonlyArray<string> =>
  items.map((item) => (item.kind === "row" ? String(item.at) : `gap${item.gap}:${item.hidden}${item.up ? "u" : ""}${item.down ? "d" : ""}`))

const onlyGap =
  (gap: number, reveal: Reveal) =>
  (at: number): Reveal =>
    at === gap ? reveal : { top: 0, bottom: 0 }

describe("hunkItems", () => {
  const plain = diffRows(lines(60), lines(60))

  it("残す行の前後3行だけを出し、間の行を数えて畳む", () => {
    expect(outline(hunkItems(plain, new Set([10, 40])))).toStrictEqual([
      "gap0:7u",
      "7",
      "8",
      "9",
      "10",
      "11",
      "12",
      "13",
      "gap1:23ud",
      "37",
      "38",
      "39",
      "40",
      "41",
      "42",
      "43",
      "gap2:16d"
    ])
  })

  it("近い行の前後はつなげ、ファイルの先頭の見出しは畳む行が無くても出す", () => {
    expect(outline(hunkItems(plain.slice(0, 9), new Set([1, 6])))).toStrictEqual(["gap0:0u", "0", "1", "2", "3", "4", "5", "6", "7", "8"])
  })

  it("広げた行は畳む行の上下に出し、全部広げると畳む行が消える", () => {
    const reveal = { top: 20, bottom: 0 }
    const opened = outline(hunkItems(plain, new Set([10, 40]), onlyGap(1, reveal)))

    expect(opened.slice(7, 30)).toContain("33")
    expect(opened).toContain("gap1:3ud")

    const all = outline(hunkItems(plain, new Set([10, 40]), onlyGap(1, expand(reveal, "all", 3))))

    expect(all.filter((item) => item.startsWith("gap1"))).toStrictEqual([])
    expect(new Set(all).size).toBe(all.length)
  })

  it("広げすぎても、同じ行を2回出さない", () => {
    const items = outline(hunkItems(plain, new Set([10, 40]), () => ({ top: 100, bottom: 100 })))

    expect(new Set(items).size).toBe(items.length)
    expect(items.filter((item) => !item.startsWith("gap"))).toHaveLength(60)
  })

  it("見出しは、続く行の変更前と変更後の範囲を書く", () => {
    const rows = diffRows(lines(10), [...lines(4), "new", ...lines(10).slice(5)])

    expect(hunkHeader(rows.slice(1, 8))).toBe("@@ -2,6 +2,6 @@")
    expect(hunkItems(rows, new Set([4, 5])).find((item) => item.kind === "gap")).toMatchObject({ header: "@@ -2,7 +2,7 @@" })
    expect(hunkHeader(diffRows([], ["a"]))).toBe("@@ -0,0 +1,1 @@")
  })

  it("上に広げると下の端から、下に広げると上の端から20行ずつ出す", () => {
    expect(expand({ top: 0, bottom: 0 }, "up", 50)).toStrictEqual({ top: 0, bottom: 20 })
    expect(expand({ top: 0, bottom: 0 }, "down", 50)).toStrictEqual({ top: 20, bottom: 0 })
  })
})
