import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"
import { rolldown } from "rolldown"

interface Source {
  readonly input: string
  readonly minify: boolean
  readonly platform: "node" | "browser"
}

interface Target extends Source {
  readonly outputs: ReadonlyArray<string>
}

const SKILLS = ["swarm-review", "swarm-review-respond"]

const targets: ReadonlyArray<Target> = [
  { input: "src/entrypoints/extension/extension.ts", outputs: ["dist/extension.js"], minify: true, platform: "node" },
  {
    input: "src/entrypoints/cli/swarm-review.ts",
    outputs: SKILLS.map((skill) => `skills/${skill}/scripts/swarm-review.mjs`),
    minify: false,
    platform: "node"
  }
]

const path = (relative: string): string => fileURLToPath(new URL(`../${relative}`, import.meta.url))

const VIEWER_SCRIPT = '<script type="module" src="./viewer.ts"></script>'

const BROWSER_CONDITIONS = ["production", "import", "browser", "default"]

const bundleCode = async (source: Source): Promise<string> => {
  const build = await rolldown({
    input: path(source.input),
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

const write = async (output: string, contents: string): Promise<void> => {
  await mkdir(path(output.replace(/\/[^/]+$/u, "")), { recursive: true })
  await writeFile(path(output), contents)
}

const bundle = async (target: Target): Promise<void> => {
  const code = await bundleCode(target)

  await Promise.all(target.outputs.map((output) => write(output, code)))
}

const STYLESHEET = /<link rel="stylesheet" href="\.\/([\w-]+\.css)" \/>/gu

const minifyCss = (css: string): string =>
  css
    .replaceAll(/\/\*[\s\S]*?\*\//gu, "")
    .replaceAll(/\s+/gu, " ")
    .replaceAll(/\s*([{};,>])\s*/gu, "$1")
    .trim()

const inlineStyles = async (template: string): Promise<string> => {
  const names = [...template.matchAll(STYLESHEET)].map((match) => match[1] ?? "")

  if (names.length === 0) throw new Error("src/entrypoints/web/viewer.htmlにスタイルシートがありません")

  const sheets = new Map(
    await Promise.all(names.map(async (name) => [name, minifyCss(await readFile(path(`src/entrypoints/web/${name}`), "utf8"))] as const))
  )

  return template.replaceAll(STYLESHEET, (_, name: string) => `<style>${sheets.get(name) ?? ""}</style>`)
}

const buildViewer = async (): Promise<void> => {
  const template = await inlineStyles(await readFile(path("src/entrypoints/web/viewer.html"), "utf8"))
  const code = await bundleCode({ input: "src/entrypoints/web/viewer.ts", minify: true, platform: "browser" })

  if (!template.includes(VIEWER_SCRIPT)) throw new Error(`src/entrypoints/web/viewer.htmlに${VIEWER_SCRIPT}がありません`)

  await write(
    "dist/swarm-review-viewer.html",
    template.replace(VIEWER_SCRIPT, () => `<script type="module">${code.replaceAll("</script", "<\\/script")}</script>`)
  )
}

await rm(path("dist"), { recursive: true, force: true })

await Promise.all(SKILLS.map((skill) => rm(path(`skills/${skill}/scripts`), { recursive: true, force: true })))

await Promise.all([...targets.map((target) => bundle(target)), buildViewer()])
