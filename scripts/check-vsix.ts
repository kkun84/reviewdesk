import { fileURLToPath } from "node:url"
import { listFiles, PackageManager } from "@vscode/vsce"

const expected = [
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
  "package.json",
  "package.nls.json",
  "package.nls.ja.json",
  "README.md",
  "LICENSE",
  "CHANGELOG.md"
]

const isLocalization = (file: string): boolean => /^l10n\/bundle\.l10n(?:\.[\w-]+)?\.json$/u.test(file)

const files = await listFiles({ cwd: fileURLToPath(new URL("../", import.meta.url)), packageManager: PackageManager.None })
const unexpected = files.filter((file) => !expected.includes(file) && !isLocalization(file))
const missing = expected.filter((file) => !files.includes(file))

if (unexpected.length > 0) {
  console.error(`.vsixに許可していないファイルが入ります。.vscodeignoreを直してください:\n${unexpected.join("\n")}`)
  process.exitCode = 1
} else if (missing.length > 0) {
  console.error(
    `.vsixに入るはずのファイルがありません。pnpm buildを実行したか、.vscodeignoreが正しいかを確かめてください:\n${missing.join("\n")}`
  )
  process.exitCode = 1
} else {
  console.log(`.vsixの中身を確かめました(${files.length}ファイル)`)
}
