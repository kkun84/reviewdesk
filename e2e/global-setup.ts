import { readFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { downloadAndUnzipVSCode } from "@vscode/test-electron"
import { Schema } from "effect"

const Editor = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

const Extension = Schema.fromJsonString(Schema.Struct({ engines: Schema.Struct({ vscode: Schema.String }) }))

const minorOf = (version: string): string => /\d+\.\d+/u.exec(version)?.[0] ?? version

const checkMinimumVersion = async (executable: string): Promise<void> => {
  const { version } = Schema.decodeSync(Editor)(await readFile(join(dirname(executable), "resources/app/package.json"), "utf8"))
  const { engines } = Schema.decodeSync(Extension)(await readFile(resolve(import.meta.dirname, "../package.json"), "utf8"))

  if (minorOf(version) !== minorOf(engines.vscode)) {
    throw new Error(
      `渡されたVS Codeは${version}で、package.jsonのengines.vscode(${engines.vscode})の下限と違います。LinuxのE2Eは、対応する最低のバージョンで動くことを確かめます。flake.lockの更新でVS Codeが上がったなら、engines.vscodeを^${minorOf(version)}.0に上げてください`
    )
  }
}

export default async (): Promise<void> => {
  const executable = process.env["VSCODE_EXECUTABLE"]

  if (process.platform === "linux") {
    if (executable === undefined || process.env["DISPLAY"] === undefined) {
      throw new Error(
        "LinuxのE2Eは、Nixのe2eシェルのVS Codeを、仮想の画面で動かします。nix develop .#e2e --command pnpm test:e2e で動かしてください"
      )
    }

    await checkMinimumVersion(executable)
  }

  process.env["VSCODE_EXECUTABLE"] = executable ?? (await downloadAndUnzipVSCode("stable"))
}
