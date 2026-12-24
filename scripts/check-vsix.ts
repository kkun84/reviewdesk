import { fileURLToPath } from "node:url"
import { listFiles, PackageManager } from "@vscode/vsce"

const REQUIRED: ReadonlyArray<string> = [
  "dist/extension.js",
  "skills/reviewdesk-record/SKILL.md",
  "skills/reviewdesk-record/schemas/findings.schema.json",
  "skills/reviewdesk-record/schemas/changes.schema.json",
  "skills/reviewdesk-record/scripts/reviewdesk.mjs",
  "skills/reviewdesk-record/scripts/reviewdesk.py",
  "skills/reviewdesk-record/scripts/reviewdesk.ps1",
  "skills/reviewdesk-record/scripts/reviewdesk.sh",
  "skills/swarm-review/SKILL.md",
  "skills/reviewdesk-respond/SKILL.md",
  "skills/reviewdesk-respond/scripts/reviewdesk.mjs",
  "skills/reviewdesk-respond/scripts/reviewdesk.py",
  "skills/reviewdesk-respond/scripts/reviewdesk.ps1",
  "skills/reviewdesk-respond/scripts/reviewdesk.sh",
  "l10n/bundle.l10n.ja.json",
  "package.json",
  "package.nls.json",
  "package.nls.ja.json",
  "README.md",
  "LICENSE",
  "CHANGELOG.md"
]

const TRANSLATION = /^l10n\/bundle\.l10n\.[\w-]+\.json$/u

const files = await listFiles({ cwd: fileURLToPath(new URL("../", import.meta.url)), packageManager: PackageManager.None })
const unexpected = files.filter((file) => !REQUIRED.includes(file) && !TRANSLATION.test(file))
const missing = REQUIRED.filter((file) => !files.includes(file))

if (unexpected.length > 0) {
  console.error(`.vsixに許可していないファイルが入ります。.vscodeignoreを直してください:\n${unexpected.join("\n")}`)
  process.exitCode = 1
}

if (missing.length > 0) {
  console.error(
    `.vsixに必要なファイルが入りません。pnpm buildで作られるファイルかを確かめ、.vscodeignoreで除外を打ち消してください:\n${missing.join("\n")}`
  )
  process.exitCode = 1
}

if (unexpected.length === 0 && missing.length === 0) {
  console.log(`.vsixの中身を確かめました(${files.length}ファイル)`)
}
