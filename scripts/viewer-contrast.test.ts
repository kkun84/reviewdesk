import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const BASE_CSS = readFileSync(resolve(import.meta.dirname, "../src/entrypoints/web/base.css"), "utf8")

const DARK = "@media (prefers-color-scheme: dark)"

type Palette = ReadonlyMap<string, string>

const palettes = (css: string): ReadonlyMap<string, Palette> =>
  new Map(
    [...css.matchAll(/\.skin-(\w+) \{([^}]*)\}/gu)].map((block) => [
      block[1] ?? "",
      new Map([...(block[2] ?? "").matchAll(/--([\w-]+):\s*([^;]+);/gu)].map((entry) => [entry[1] ?? "", (entry[2] ?? "").trim()]))
    ])
  )

const darkStart = BASE_CSS.indexOf(DARK)
const LIGHT = palettes(BASE_CSS.slice(0, darkStart))
const DARK_OVERRIDES = palettes(BASE_CSS.slice(darkStart, BASE_CSS.indexOf("\n}\n", darkStart)))

interface Rgba {
  readonly r: number
  readonly g: number
  readonly b: number
  readonly a: number
}

const parseHex = (color: string): Rgba => {
  const digits = color.replace("#", "")
  const full = digits.length <= 4 ? digits.replaceAll(/(.)/gu, "$1$1") : digits
  const channel = (at: number): number => Number.parseInt(full.slice(at, at + 2), 16)

  return { r: channel(0), g: channel(2), b: channel(4), a: full.length === 8 ? channel(6) / 255 : 1 }
}

const over = (top: Rgba, below: Rgba): Rgba => ({
  r: top.r * top.a + below.r * (1 - top.a),
  g: top.g * top.a + below.g * (1 - top.a),
  b: top.b * top.a + below.b * (1 - top.a),
  a: 1
})

const linear = (value: number): number => {
  const scaled = value / 255

  return scaled <= 0.03928 ? scaled / 12.92 : ((scaled + 0.055) / 1.055) ** 2.4
}

const luminance = (color: Rgba): number => 0.2126 * linear(color.r) + 0.7152 * linear(color.g) + 0.0722 * linear(color.b)

const contrast = (first: Rgba, second: Rgba): number => {
  const [light, dark] = [luminance(first), luminance(second)].toSorted((left, right) => right - left)

  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05)
}

const TEXT_ON = {
  swarm: [
    ["fg", "bg"],
    ["muted", "bg"],
    ["accent", "bg"],
    ["error", "bg"],
    ["warning", "bg"],
    ["done", "bg"],
    ["on-accent", "accent-bg"],
    ["muted", "panel"],
    ["fg", "added"],
    ["fg", "removed"],
    ["fg", "mark"],
    ["fg", "notice"]
  ],
  github: [
    ["fg", "bg"],
    ["muted", "bg"],
    ["accent", "bg"],
    ["error", "bg"],
    ["warning", "bg"],
    ["done", "bg"],
    ["on-accent", "accent-bg"],
    ["muted", "panel"],
    ["fg", "added"],
    ["fg", "removed"],
    ["fg", "added-num"],
    ["fg", "removed-num"],
    ["muted", "hunk"],
    ["muted", "hunk-num"],
    ["fg", "mark"],
    ["fg", "notice"],
    ["accent", "selected"],
    ["muted", "header"]
  ],
  vscode: [
    ["fg", "bg"],
    ["muted", "bg"],
    ["accent", "bg"],
    ["error", "bg"],
    ["warning", "bg"],
    ["done", "bg"],
    ["on-accent", "accent-bg"],
    ["muted", "workbench"],
    ["muted", "panel"],
    ["line-number", "bg"],
    ["muted", "widget"],
    ["accent", "widget"],
    ["fg", "selected"],
    ["strong", "selected-focus"],
    ["status-warning", "panel"],
    ["muted", "reply-input"],
    ["fg", "secondary"],
    ["fg", "added"],
    ["fg", "removed"],
    ["fg", "range-active"]
  ]
} satisfies Readonly<Record<string, ReadonlyArray<readonly [text: string, background: string]>>>

const colorOf = (palette: Palette, name: string): Rgba => parseHex(palette.get(name) ?? "#000")

const paletteOf = (scheme: string, skin: string): Palette =>
  new Map([...(LIGHT.get(skin) ?? []), ...(scheme === "dark" ? (DARK_OVERRIDES.get(skin) ?? []) : [])])

const cases = ["light", "dark"].flatMap((scheme) =>
  Object.entries(TEXT_ON).flatMap(([skin, pairs]) =>
    pairs.map(([text, background]) => ({ scheme, skin, text, background, palette: paletteOf(scheme, skin) }))
  )
)

describe("HTMLのビューアーの配色", () => {
  it.each(cases)("$scheme の $skin で、--$text の文字は --$background の上でコントラスト比が4.5以上", ({ text, background, palette }) => {
    const page = colorOf(palette, "bg")
    const behind = over(colorOf(palette, background), page)

    expect(contrast(over(colorOf(palette, text), behind), behind)).toBeGreaterThanOrEqual(4.5)
  })

  it("3つの表示の明るい配色と暗い配色を、どれも読む", () => {
    expect([...LIGHT.keys()]).toStrictEqual(["swarm", "github", "vscode"])
    expect([...DARK_OVERRIDES.keys()]).toStrictEqual(["swarm", "github", "vscode"])
  })
})
