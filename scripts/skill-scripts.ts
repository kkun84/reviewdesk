import { mkdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { Schema } from "effect"
import { rolldown } from "rolldown"

interface Source {
  readonly input: string
  readonly minify: boolean
  readonly platform: "node" | "browser"
}

interface SkillScript {
  readonly name: string
  readonly contents: string
}

const PORTS = ["reviewdesk.py", "reviewdesk.ps1", "reviewdesk.sh"]

const VERSION = "__REVIEWDESK_VERSION__"

const BYTE_ORDER_MARK = "\u{FEFF}"

const BROWSER_CONDITIONS = ["production", "import", "browser", "default"]

const PackageJson = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

export const repositoryPath = (relative: string): string => fileURLToPath(new URL(`../${relative}`, import.meta.url))

export const bundleCode = async (source: Source): Promise<string> => {
  const build = await rolldown({
    input: repositoryPath(source.input),
    platform: source.platform,
    external: ["vscode"],
    logLevel: "warn",
    ...(source.platform === "browser" ? { resolve: { conditionNames: BROWSER_CONDITIONS } } : {})
  })

  try {
    const { output } = await build.generate({
      format: "esm",
      minify: source.minify,
      comments: { legal: false },
      codeSplitting: false
    })

    return output[0].code
  } finally {
    await build.close()
  }
}

const readPort = async (name: string, version: string): Promise<SkillScript> => {
  const source = await readFile(repositoryPath(`scripts/runtimes/${name}`), "utf8")
  const contents = source.replaceAll("\r\n", "\n").replaceAll(VERSION, version)

  return { name, contents: name.endsWith(".ps1") ? `${BYTE_ORDER_MARK}${contents}` : contents }
}

export const portScripts = async (): Promise<ReadonlyArray<SkillScript>> => {
  const { version } = Schema.decodeSync(PackageJson)(await readFile(repositoryPath("package.json"), "utf8"))

  return Promise.all(PORTS.map((name) => readPort(name, version)))
}

export const nodeScript = async (): Promise<SkillScript> => ({
  name: "reviewdesk.mjs",
  contents: await bundleCode({ input: "src/entrypoints/cli/reviewdesk.ts", minify: false, platform: "node" })
})

export const writeScripts = async (folder: string, scripts: ReadonlyArray<SkillScript>): Promise<void> => {
  await mkdir(folder, { recursive: true })
  await Promise.all(scripts.map(({ name, contents }) => writeFile(join(folder, name), contents)))
}
