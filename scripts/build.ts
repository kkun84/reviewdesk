import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { bundle, bundleCode, nodeScript, portScripts, repositoryPath, writeScripts } from "./skill-scripts.ts"

const SCRIPT_FOLDERS = ["skills/reviewdesk-record/scripts", "skills/reviewdesk-respond/scripts"].map((folder) => repositoryPath(folder))

const VIEWER_SCRIPT = '<script type="module" src="./viewer.ts"></script>'

const buildExtension = async (): Promise<void> => {
  const code = await bundleCode({ input: "src/entrypoints/extension/extension.ts", minify: true, platform: "node" })
  await writeFile(repositoryPath("dist/extension.js"), code)
}

const EXTERNAL_FILE = /<(?!a\b)[a-z]+\b[^>]*?\s(?:src|srcset|href)=(?!["']?data:)[^>]*>|url\((?!["']?data:)[^)]*\)|@import\b[^;]*;/gu

const buildViewer = async (): Promise<void> => {
  const template = await readFile(repositoryPath("src/entrypoints/web/viewer.html"), "utf8")
  const { code, imports } = await bundle({ input: "src/entrypoints/web/viewer.ts", minify: true, platform: "browser" })

  if (!template.includes(VIEWER_SCRIPT)) throw new Error(`src/entrypoints/web/viewer.htmlに${VIEWER_SCRIPT}がありません`)

  const outside = [...(template.replace(VIEWER_SCRIPT, "").match(EXTERNAL_FILE) ?? []), ...imports]

  if (outside.length > 0) {
    throw new Error(
      `HTMLのビューアが、外のファイルを読んでいます。1つのHTMLファイルだけで配って動かすので、中身をHTMLかバンドルに含めるか、data:のURLにします:\n${outside.join("\n")}`
    )
  }

  await writeFile(
    repositoryPath("dist/reviewdesk-viewer.html"),
    template.replace(VIEWER_SCRIPT, () => `<script type="module">${code.replaceAll("</script", "<\\/script")}</script>`)
  )
}

const buildSkillScripts = async (): Promise<void> => {
  const scripts = [await nodeScript(), ...(await portScripts())]
  await Promise.all(SCRIPT_FOLDERS.map((folder) => writeScripts(folder, scripts)))
}

await Promise.all([repositoryPath("dist"), ...SCRIPT_FOLDERS].map((folder) => rm(folder, { recursive: true, force: true })))

await mkdir(repositoryPath("dist"), { recursive: true })

await Promise.all([buildExtension(), buildViewer(), buildSkillScripts()])
