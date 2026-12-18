import { fileURLToPath } from "node:url"
import { listFiles, PackageManager } from "@vscode/vsce"

const allowed = (file: string): boolean =>
  [
    "dist/extension.js",
    "skills/swarm-review/SKILL.md",
    "skills/swarm-review/scripts/reviewdesk.mjs",
    "skills/reviewdesk-respond/SKILL.md",
    "skills/reviewdesk-respond/scripts/reviewdesk.mjs",
    "package.json",
    "package.nls.json",
    "package.nls.ja.json",
    "README.md",
    "LICENSE",
    "CHANGELOG.md"
  ].includes(file) || /^l10n\/bundle\.l10n(?:\.[\w-]+)?\.json$/u.test(file)

const files = await listFiles({ cwd: fileURLToPath(new URL("../", import.meta.url)), packageManager: PackageManager.None })
const unexpected = files.filter((file) => !allowed(file))

if (unexpected.length > 0) {
  console.error(`.vsixに許可していないファイルが入ります。.vscodeignoreを直してください:\n${unexpected.join("\n")}`)
  process.exitCode = 1
} else {
  console.log(`.vsixの中身を確かめました(${files.length}ファイル)`)
}
