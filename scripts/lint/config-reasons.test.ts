import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { describe, expect, it } from "vitest"

const REMEDY = "すぐ上の行に、外す理由を//のコメントで1行書く。理由が無いと、後から読む人が、外したままでよいかを判断できない"

const FORM = '規則は"規則の名前": "off"の1行で外し、overridesの項目は{の後で改行する。この形だけが、理由の有無を確かめられる'

const NEEDS_REASON = /^ {4}(?:\{|"[^"]+": "off",?)$/

const OTHER_FORMS = [
  /^ {4}"[^"]+": "off"(?!,?$)/,
  /^ {4}"[^"]+": (?:"allow"|0\b|\[(?:"off"|"allow"|0\b))/,
  /^ {6}(?:"off"|"allow"|0),$/,
  /^ {4}\{.*"files":/
]

const problems = (config: string): ReadonlyArray<string> => {
  const lines = config.split("\n")

  return lines.flatMap((line, at) => {
    const place = `.oxlintrc.json:${at + 1}: ${line.trim()}`

    if (OTHER_FORMS.some((form) => form.test(line))) return [`${place} は、決めた形で書いていない。${FORM}`]

    return NEEDS_REASON.test(line) && !/^ {4}\/\/ ./.test(lines[at - 1] ?? "") ? [`${place} に理由が無い。${REMEDY}`] : []
  })
}

describe("oxlintの設定の理由", () => {
  it("規則を外す行とoverridesの各項目には、すぐ上に理由のコメントがある", () => {
    expect(problems(readFileSync(resolve(import.meta.dirname, "../../.oxlintrc.json"), "utf8"))).toStrictEqual([])
  })

  it("理由の無い行を、場所と直し方とともに示す", () => {
    const config = [
      '  "rules": {',
      '    "max-lines": "off",',
      "    // 理由",
      '    "no-redeclare": "off"',
      "  },",
      '  "overrides": [',
      "    {"
    ]

    expect(problems(config.join("\n"))).toStrictEqual([
      `.oxlintrc.json:2: "max-lines": "off", に理由が無い。${REMEDY}`,
      `.oxlintrc.json:7: { に理由が無い。${REMEDY}`
    ])
  })

  it.each([
    '    "no-console": "allow",',
    '    "no-console": "off", // 理由',
    '    "no-console": 0,',
    '    "no-console": ["off"],',
    '    "no-console": ["allow", { "allow": ["warn"] }],',
    '    "no-console": [0]',
    '      "off",',
    '    { "files": ["src/core/fix.ts"], "rules": { "no-console": "off" } },'
  ])("理由があっても、理由を確かめられない形(%s)では外せない", (line) => {
    expect(problems(["    // 理由", line].join("\n"))).toStrictEqual([
      `.oxlintrc.json:2: ${line.trim()} は、決めた形で書いていない。${FORM}`
    ])
  })
})
