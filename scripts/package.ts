import { fileURLToPath } from "node:url"
import { createVSIX } from "@vscode/vsce"
import { currentVersion, readManifest } from "./release/current-version.ts"

const root = new URL("../", import.meta.url)
const version = currentVersion(root)

await createVSIX({
  cwd: fileURLToPath(root),
  dependencies: false,
  packagePath: `${readManifest(root).name}-${version}.vsix`,
  version,
  updatePackageJson: false,
  preRelease: true
})
