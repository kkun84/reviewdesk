import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { bundleCode, nodeScript, portScripts, repositoryPath, writeScripts } from "./skill-scripts.ts"

const SCRIPT_FOLDERS = ["skills/reviewdesk-record/scripts", "skills/reviewdesk-respond/scripts"].map((folder) => repositoryPath(folder))

const VIEWER_SCRIPT = '<script type="module" src="./viewer.ts"></script>'

const buildExtension = async (): Promise<void> => {
  const code = await bundleCode({ input: "src/entrypoints/extension/extension.ts", minify: true, platform: "node" })
  await writeFile(repositoryPath("dist/extension.js"), code)
}

const buildViewer = async (): Promise<void> => {
  const template = await readFile(repositoryPath("src/entrypoints/web/viewer.html"), "utf8")
  const code = await bundleCode({ input: "src/entrypoints/web/viewer.ts", minify: true, platform: "browser" })

  if (!template.includes(VIEWER_SCRIPT)) throw new Error(`src/entrypoints/web/viewer.htmlに${VIEWER_SCRIPT}がありません`)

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
