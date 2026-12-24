import { readdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { Predicate, Schema } from "effect"
import { parseSync, Visitor } from "oxc-parser"
import { describe, expect, it } from "vitest"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const Texts = Schema.fromJsonString(Schema.Record(Schema.String, Schema.String))

const readTexts = (path: string): Readonly<Record<string, string>> =>
  Schema.decodeSync(Texts)(readFileSync(resolve(REPO_ROOT, path), "utf8"))

const sourceFiles = (): ReadonlyArray<string> =>
  readdirSync(resolve(REPO_ROOT, "src"), { withFileTypes: true, recursive: true }).flatMap((entry) =>
    entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts") ? [join(entry.parentPath, entry.name)] : []
  )

const COUNTED = /\{\d\}(?:件|個|ファイル|行|か所|回|人|つ|日)/u

const L10N_CALL = /\.l10n\.t$/u

interface Used {
  readonly keys: ReadonlyArray<string>
  readonly computed: ReadonlyArray<string>
}

const usedIn = (file: string): Used => {
  const source = readFileSync(file, "utf8")
  const keys: Array<string> = []
  const computed: Array<string> = []
  new Visitor({
    CallExpression: (node) => {
      if (!L10N_CALL.test(source.slice(node.callee.start, node.callee.end))) return

      const [first] = node.arguments

      if (first?.type === "Literal" && Predicate.isString(first.value)) {
        keys.push(first.value)
      } else if (first?.type === "ObjectExpression") {
        const fields = new Map(
          first.properties.flatMap((property) =>
            property.type === "Property" && property.key.type === "Identifier" && property.value.type === "Literal"
              ? [[property.key.name, String(property.value.value)] as const]
              : []
          )
        )

        keys.push(`${fields.get("message")}/${fields.get("comment")}`)
      } else {
        computed.push(`${file}: ${source.slice(node.start, node.end)}`)
      }
    }
  }).visit(parseSync(file, source).program)

  return { keys, computed }
}

describe("実行時の文言の翻訳", () => {
  const used = sourceFiles().map((file) => usedIn(file))
  const keys = new Set(used.flatMap((entry) => entry.keys))
  const translations = readTexts("l10n/bundle.l10n.ja.json")
  const translated = Object.keys(translations)
  const counted = Object.entries(translations).filter(([, label]) => COUNTED.test(label))
  const unpaired = counted.filter(([key, label]) => !counted.some(([other, same]) => other !== key && same === label))

  it("vscode.l10n.tの文言を読み取れる", () => {
    expect(keys).toContain("Reviewdesk")
    expect(keys).toContain("Open/finding state")
  })

  it("vscode.l10n.tの文言は、翻訳を突き合わせられるように文字列で直に書く", () => {
    expect(used.flatMap((entry) => entry.computed)).toStrictEqual([])
  })

  it("vscode.l10n.tの文言は、全て日本語の翻訳がある", () => {
    expect([...keys].filter((key) => !translated.includes(key))).toStrictEqual([])
  })

  it("件数の入る英語の文言は、vscode.l10n.tが件数で文言を選ばないので、日本語の訳が同じ単数と複数の文言を対で持つ", () => {
    expect(counted.map(([key]) => key)).toContain("{0} findings")
    expect(unpaired, "英語の単数か複数の片方しか無い。もう片方の文言を、同じ日本語の訳で足し、件数が1かどうかで選んで渡す").toStrictEqual(
      []
    )
  })

  it("日本語の翻訳に、使っていない文言を残さない", () => {
    expect(translated.filter((key) => !keys.has(key))).toStrictEqual([])
  })
})

describe("package.jsonの文言の翻訳", () => {
  const placeholders = [...readFileSync(resolve(REPO_ROOT, "package.json"), "utf8").matchAll(/"%(?<key>[^%"]+)%"/gu)].map(
    (match) => match.groups?.["key"] ?? ""
  )

  it("package.jsonの文言を読み取れる", () => {
    expect(placeholders).toContain("displayName")
  })

  it.each(["package.nls.json", "package.nls.ja.json"])("%sは、package.jsonの文言をちょうど全て持つ", (file) => {
    expect(Object.keys(readTexts(file)).toSorted()).toStrictEqual([...new Set(placeholders)].toSorted())
  })
})
