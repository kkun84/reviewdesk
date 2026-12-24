import { existsSync, readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"
import { nodeScript, portScripts } from "./skill-scripts.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const PackageJson = Schema.fromJsonString(
  Schema.Struct({ contributes: Schema.Struct({ chatSkills: Schema.Array(Schema.Struct({ path: Schema.String })) }) })
)

const skillFile = (folder: string): string => resolve(REPO_ROOT, "skills", folder, "SKILL.md")

const folders = readdirSync(resolve(REPO_ROOT, "skills")).filter((folder) => existsSync(skillFile(folder)))

const readSkill = (folder: string): string => readFileSync(skillFile(folder), "utf8")

const frontMatterOf = (folder: string): string => /^---\n(.*?)\n---\n/su.exec(readSkill(folder))?.[1] ?? ""

const FrontMatter = Schema.Struct({
  name: Schema.String,
  description: Schema.String,
  "disable-model-invocation": Schema.optional(Schema.Boolean)
})

const MAX_DESCRIPTION = 1024

const REFERENCE = /<([a-z-]+)のSKILL\.mdのパス>の「([^」]+)」/gu

const readFrontMatter = (folder: string): typeof FrontMatter.Type => Schema.decodeUnknownSync(FrontMatter)(parse(frontMatterOf(folder)))

const PRODUCTS = /\b(?:anthropic|claude|cline|codex|copilot|cursor|gemini|gpt|openai|windsurf)\b/giu

const PRODUCT_TOOLS = /\b(?:AskUserQuestion|runSubagent|SendMessage|TodoWrite)\b|\b(?:agent|task)`?ツール/giu

const headingsOf = (folder: string): ReadonlySet<string> =>
  new Set(Array.from(readSkill(folder).matchAll(/^#+ (.+)$/gmu), ([, heading = ""]) => heading))

const brokenReferences = (folder: string): ReadonlyArray<string> =>
  [...readSkill(folder).matchAll(REFERENCE)].flatMap(([reference, target = "", heading = ""]) =>
    headingsOf(target).has(heading) ? [] : [reference]
  )

const bundledFiles = async (folder: string): Promise<ReadonlySet<string>> => {
  const schemas = resolve(REPO_ROOT, "skills", folder, "schemas")

  return new Set([
    ...(await portScripts()).map(({ name }) => `scripts/${name}`),
    ...(existsSync(schemas) ? readdirSync(schemas).map((name) => `schemas/${name}`) : [])
  ])
}

describe("スキル", () => {
  it("skillsの全てのスキルを、拡張機能が配る", () => {
    const { contributes } = Schema.decodeSync(PackageJson)(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))

    expect(
      contributes.chatSkills.map(({ path }) => path).toSorted(),
      "package.jsonのchatSkillsに無いスキルは、拡張機能を入れても使えません。skillsのフォルダと同じスキルを並べます"
    ).toStrictEqual(folders.map((folder) => `./skills/${folder}/SKILL.md`).toSorted())
  })

  it.each(folders)("%sのフロントマターのnameは、フォルダと同じ名前にする", (folder) => {
    expect(readFrontMatter(folder).name).toBe(folder)
  })

  it.each(folders)("%sのdescriptionは、空でなく、Agent Skillsの上限の1024文字に収める", (folder) => {
    const { description } = readFrontMatter(folder)

    expect(description.trim(), "エージェントは、descriptionだけを見てスキルを使うかを決めます").not.toBe("")
    expect(description.length).toBeLessThanOrEqual(MAX_DESCRIPTION)
  })

  it.each(folders)("%sが指す他のスキルの見出しは、そのスキルにある", (folder) => {
    expect(brokenReferences(folder)).toStrictEqual([])
  })

  it.each(folders)("%sが指すスクリプトとJSON Schemaは、そのスキルのフォルダにある", async (folder) => {
    const bundled = await bundledFiles(folder)

    expect(
      Array.from(readSkill(folder).matchAll(/(?:scripts|schemas)\/[\w.-]+/gu), ([path]) => path).filter((path) => !bundled.has(path))
    ).toStrictEqual([])
  })

  it("サブエージェントを動かすかコードを直すスキルは、利用者が頼んだ時だけ動かし、他のスキルが名前で呼ぶスキルは、エージェントも読み込める", () => {
    const manual = folders.filter((folder) => readFrontMatter(folder)["disable-model-invocation"] === true)

    expect(
      manual,
      "エージェントが自分の判断で読み込むと、利用者が頼んでいないのにサブエージェントを多数動かしたりコードを直したりするので、disable-model-invocationはtrueにします。reviewdesk-recordに付けると、swarm-reviewから使えなくなります"
    ).toStrictEqual(["reviewdesk-respond", "swarm-review"])
  })

  it("配る書き出しスクリプトは縮めず、中身を読めるようにする", async () => {
    const { contents } = await nodeScript()

    expect(
      contents,
      "scripts/skill-scripts.tsのnodeScriptのminifyは、falseのままにします。動かす前に、エージェントや利用者が、中身を読んで何をするかを確かめます"
    ).toContain("const parseFindingsFile = ")
  })

  it("PowerShellの書き出しスクリプトだけは、BOMを付けて配る", async () => {
    const scripts = await portScripts()

    expect(
      scripts.filter(({ contents }) => contents.startsWith("\u{FEFF}")).map(({ name }) => name),
      "Windows PowerShell 5.1は、BOMの無いファイルをその国の文字コードで読むので、日本語の文が壊れます。PythonとシェルはBOMがあると動きません"
    ).toStrictEqual(["reviewdesk.ps1"])
  })

  it.each(folders)("%sは、特定のエージェント製品の名前や、製品に固有のツールの名前を書かない", (folder) => {
    const skill = readSkill(folder)

    expect(
      [...skill.matchAll(PRODUCTS), ...skill.matchAll(PRODUCT_TOOLS)].map(([word]) => word),
      "スキルは、どのエージェントでも動くように「サブエージェントを起動する」のように動作で書きます。製品ごとの事情は、その製品を呼ぶ側(action.ymlのプロンプトなど)に書きます"
    ).toStrictEqual([])
  })
})
