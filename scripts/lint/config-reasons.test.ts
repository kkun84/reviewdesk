import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

type Config = { readonly file: string; readonly needsReason: RegExp; readonly otherForms: ReadonlyArray<RegExp> }

const FALLOW: Config = {
  file: ".fallowrc.json",
  needsReason: /^(?: {2}"(?!\$schema")[^"]+": (?!\{$)| {4}"[^"]+": )/,
  otherForms: []
}

const TSCONFIG: Config = {
  file: "tsconfig.base.json",
  needsReason: /^ *"[^"]+": "off",?$/,
  otherForms: [/^ {10}"[^"]+": "off"(?!,?$)/]
}

const REMEDY = "すぐ上の行に、既定から変える理由を//のコメントで1行書く。理由が無いと、後から読む人が、変えたままでよいかを判断できない"

const FORM = '診断は"名前": "off"の1行で外す。この形だけが、理由の有無を確かめられる'

const problems = ({ file, needsReason, otherForms }: Config, text: string): ReadonlyArray<string> => {
  const lines = text.split("\n")

  return lines.flatMap((line, at) => {
    const place = `${file}:${at + 1}: ${line.trim()}`

    if (otherForms.some((form) => form.test(line))) return [`${place} は、決めた形で書いていない。${FORM}`]

    return needsReason.test(line) && !/^ *\/\/ ./.test(lines[at - 1] ?? "") ? [`${place} に理由が無い。${REMEDY}`] : []
  })
}

describe("lintの設定の理由", () => {
  it.each([FALLOW, TSCONFIG].map((config) => [config.file, config] as const))(
    "%sで既定から変えた設定には、すぐ上に理由のコメントがある",
    (_, config) => {
      expect(problems(config, readFileSync(resolve(import.meta.dirname, "../..", config.file), "utf8"))).toStrictEqual([])
    }
  )

  it("tsconfigの、理由の無い診断と、形の違う診断を示す", () => {
    const text = [
      "          // 理由",
      '          "asyncFunction": "off",',
      '          "globalJson": "off",',
      '          "globalTimers": "off" // 理由'
    ]

    expect(problems(TSCONFIG, text.join("\n"))).toStrictEqual([
      `tsconfig.base.json:3: "globalJson": "off", に理由が無い。${REMEDY}`,
      `tsconfig.base.json:4: "globalTimers": "off" // 理由 は、決めた形で書いていない。${FORM}`
    ])
  })

  it("fallowの理由の無い設定を、1つずつ示す", () => {
    const text = [
      "{",
      '  "$schema": "./node_modules/fallow/schema.json",',
      "  // 理由",
      '  "entry": ["src/main.ts"],',
      '  "ignoreBinaries": ["flock"],',
      '  "health": {',
      '    "maxCrap": 0',
      "  },",
      '  "rules": { "unused-exports": "off" }',
      "}"
    ]

    expect(problems(FALLOW, text.join("\n"))).toStrictEqual([
      `.fallowrc.json:5: "ignoreBinaries": ["flock"], に理由が無い。${REMEDY}`,
      `.fallowrc.json:7: "maxCrap": 0 に理由が無い。${REMEDY}`,
      `.fallowrc.json:9: "rules": { "unused-exports": "off" } に理由が無い。${REMEDY}`
    ])
  })
})
