import { describe, expect, it } from "vitest"
import {
  anchorOf,
  connectorPath,
  defaultWidth,
  heightRange,
  isDocked,
  outlinePath,
  placeWidgets,
  type Lines,
  type Rect
} from "./placement.ts"

const lines = (rights: ReadonlyArray<number>): Lines => ({
  rows: rights.map((right, at) => ({ top: at * 19, bottom: (at + 1) * 19, right }))
})

const topOf = (rect: Rect | undefined): number => rect?.top ?? Number.NaN

const bottomOf = (rect: Rect | undefined): number => topOf(rect) + (rect?.height ?? Number.NaN)

const bounds = { left: 80, right: 1000, height: 2000 }

describe("placeWidgets", () => {
  it("コメントは範囲の高さの中央にそろえ、その高さにかかる行の右端から24px空けて置く(VS Codeの浮かぶコメント)", () => {
    const placed = placeWidgets(
      [{ key: "a", code: { left: 80, top: 95, width: 127, height: 19 }, size: { width: 320, height: 157 } }],
      bounds,
      lines([200, 300, 500, 150, 200, 207, 250, 220, 200, 210, 100])
    )

    expect(placed.get("a")).toStrictEqual({ left: 524, top: 26, width: 320, height: 157 })
  })

  it("右に置く場所が無い時は右端に寄せ、範囲の下に置く", () => {
    const placed = placeWidgets(
      [{ key: "a", code: { left: 80, top: 95, width: 800, height: 19 }, size: { width: 320, height: 100 } }],
      bounds,
      lines(Array.from({ length: 20 }, () => 900))
    )

    expect(placed.get("a")).toStrictEqual({ left: 672, top: 122, width: 320, height: 100 })
  })

  it("重なる時は前のコメントの下へずらし、利用者が動かしたコメントはその位置に置いて他を避ける", () => {
    const requests = [
      { key: "a", code: { left: 80, top: 95, width: 100, height: 19 }, size: { width: 320, height: 200 } },
      { key: "b", code: { left: 80, top: 171, width: 100, height: 19 }, size: { width: 320, height: 150 } }
    ]

    const placed = placeWidgets(requests, bounds, lines(Array.from({ length: 30 }, () => 150)))
    const first = placed.get("a")
    const second = placed.get("b")

    expect(topOf(second)).toBe(bottomOf(first) + 8)

    const chosen = placeWidgets([{ ...requests[1]!, chosen: { left: 300, offsetTop: -150 } }, requests[0]!], bounds, lines([]))

    expect(chosen.get("b")).toMatchObject({ left: 300, top: 21 })
    expect(chosen.get("a")?.top).toBeGreaterThanOrEqual(21 + 150 + 8)
  })

  it("動かした位置は編集領域の中に収める", () => {
    const placed = placeWidgets(
      [
        {
          key: "a",
          code: { left: 0, top: 0, width: 10, height: 19 },
          size: { width: 320, height: 100 },
          chosen: { left: 5000, offsetTop: -500 }
        }
      ],
      bounds,
      lines([])
    )

    expect(placed.get("a")).toMatchObject({ left: 680, top: 0 })
  })

  it("編集領域が狭い時は、コメントをコードの下に差し込む", () => {
    expect(isDocked(505, 7.7)).toBe(true)
    expect(isDocked(520, 7.7)).toBe(false)
  })
})

describe("connectorPath と outlinePath", () => {
  it("範囲の枠と、枠からコメントの見出しまでの折れ線を、VS Codeと同じ角の丸めで描く", () => {
    const rect = { left: 33, top: 95, width: 127, height: 19 }

    expect(outlinePath([rect], 4)).toBe(
      "M 156 95 Q 160 95 160 99 L 160 110 Q 160 114 156 114 L 37 114 Q 33 114 33 110 L 33 99 Q 33 95 37 95 Z"
    )
    expect(connectorPath([rect], { x: 459.15625, y: 41, direction: "horizontal" }, 4)).toBe(
      "M 160 95 L 439 95 Q 443 95 443 91 L 443 45 Q 443 41 447 41 L 459.16 41"
    )
    expect(connectorPath([rect], { x: 100, y: 100, direction: "horizontal" }, 4)).toBe("")
    expect(connectorPath([rect], { x: 300, y: 100, direction: "horizontal" }, 4)).toBe("M 160 100 L 300 100")
    expect(connectorPath([rect], { x: 108, y: 200, direction: "vertical" }, 4)).toBe("M 108 114 L 108 200")
    expect(connectorPath([rect], { x: 208, y: 200, direction: "vertical" }, 4)).toBe(
      "M 160 114 L 160 153 Q 160 157 164 157 L 204 157 Q 208 157 208 161 L 208 200"
    )
    expect(outlinePath([], 4)).toBe("")
  })
})

describe("左右だけを選んだコメント", () => {
  it("左は選んだ位置に置き、上下は自動の位置を使う", () => {
    const code = { left: 80, top: 95, width: 127, height: 19 }
    const auto = placeWidgets([{ key: "a", code, size: { width: 320, height: 157 } }], bounds, lines([]))

    const kept = placeWidgets(
      [{ key: "a", code, size: { width: 320, height: 157 }, chosen: { left: 300, offsetTop: null } }],
      bounds,
      lines([])
    )

    expect(kept.get("a")).toMatchObject({ left: 300, top: auto.get("a")?.top })
  })
})

describe("anchorOf", () => {
  const code = [{ left: 100, top: 100, width: 200, height: 19 }]

  it("コメントがコードの上か下にあれば角から縦に、左にあれば見出しの右端から、それ以外は見出しの左端から線を引く", () => {
    expect(anchorOf(code, { left: 150, top: 200, width: 320, height: 100 }, 15, 8)).toStrictEqual({
      x: 158,
      y: 200,
      direction: "vertical"
    })
    expect(anchorOf(code, { left: 150, top: 0, width: 320, height: 60 }, 15, 8)).toStrictEqual({ x: 158, y: 60, direction: "vertical" })
    expect(anchorOf(code, { left: -300, top: 50, width: 320, height: 100 }, 15, 8)).toStrictEqual({
      x: 20,
      y: 65,
      direction: "horizontal"
    })
    expect(anchorOf(code, { left: 400, top: 50, width: 320, height: 100 }, 15, 8)).toStrictEqual({
      x: 400,
      y: 65,
      direction: "horizontal"
    })
    expect(anchorOf([], { left: 400, top: 50, width: 320, height: 100 }, 15, 8)).toStrictEqual({ x: 400, y: 65, direction: "horizontal" })
  })
})

describe("既定の大きさ", () => {
  it("幅はコードの領域の4割を320pxから560pxに収め、中身の幅が320px以下なら320pxに、使える幅を超えない", () => {
    expect(defaultWidth(900, 2000, null, 700)).toBe(360)
    expect(defaultWidth(400, 2000, null, 700)).toBe(320)
    expect(defaultWidth(3000, 2000, null, 900)).toBe(560)
    expect(defaultWidth(900, 300, null, 700)).toBe(300)
  })

  it("最後に選んだ幅があればそれを使うが、中身の幅(320px以上)より広くはしない", () => {
    expect(defaultWidth(900, 2000, 480, 700)).toBe(480)
    expect(defaultWidth(900, 2000, 480, 400)).toBe(400)
    expect(defaultWidth(900, 2000, 480, 200)).toBe(320)
    expect(defaultWidth(900, 2000, 100, 700)).toBe(240)
  })

  it("高さは、返信欄などとコメントの最初の40pxを下限に、中身の高さと見えている高さを上限にする", () => {
    expect(heightRange({ fixed: 100, comments: 300 }, 1000)).toStrictEqual({ min: 140, max: 400 })
    expect(heightRange({ fixed: 100, comments: 20 }, 1000)).toStrictEqual({ min: 120, max: 120 })
    expect(heightRange({ fixed: 100, comments: 300 }, 216)).toStrictEqual({ min: 140, max: 200 })
  })
})
