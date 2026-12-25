import { readFile } from "node:fs/promises"
import { Schema } from "effect"
import { downloadAndUnzipVSCode } from "@vscode/test-electron"

const PackageJson = Schema.fromJsonString(Schema.Struct({ engines: Schema.Struct({ vscode: Schema.String }) }))

const minimumVersion = async (): Promise<string> => {
  const { engines } = Schema.decodeSync(PackageJson)(await readFile(new URL("../package.json", import.meta.url), "utf8"))

  return engines.vscode.replace(/^\^/u, "")
}

export default async (): Promise<void> => {
  process.env["VSCODE_EXECUTABLE"] ??= await downloadAndUnzipVSCode(
    process.env["VSCODE_VERSION"] === "minimum" ? await minimumVersion() : "stable"
  )
}
