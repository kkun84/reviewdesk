import { createHash } from "node:crypto"
import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const ANTI_SLOP = resolve(REPO_ROOT, "tools/oxlint/anti-slop")

const OWN_FILES: ReadonlySet<string> = new Set(["LICENSE", "UPSTREAM.md"])

const COPIED_SHA256 = "953156b599565c5ee6c70696e9e0bbdf0bd1c786d4821b0fd4d00229f2917306"

const contentHash = (): string => {
  const files = readdirSync(ANTI_SLOP, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) =>
      resolve(entry.parentPath, entry.name)
        .slice(ANTI_SLOP.length + 1)
        .replaceAll("\\", "/")
    )
    .filter((path) => !OWN_FILES.has(path))
    .toSorted()

  return files
    .reduce((hash, path) => hash.update(`${path}\0`).update(readFileSync(resolve(ANTI_SLOP, path))), createHash("sha256"))
    .digest("hex")
}

const ruleNames = (folder: string): ReadonlyArray<string> =>
  readdirSync(resolve(ANTI_SLOP, folder)).map((name) => name.replace(/\.ts$/u, ""))

const PackageJson = Schema.fromJsonString(Schema.Struct({ devDependencies: Schema.Record(Schema.String, Schema.String) }))

describe("写して使うanti-slop", () => {
  it("UPSTREAM.mdに書いた上流のコミットから写した時の内容のままである", () => {
    expect(
      contentHash(),
      "上流との差分を比べられるよう、写したファイルは書き換えません。規則を外すなら.oxlintrc.jsonで外します。上流から写し直したなら、UPSTREAM.mdのコミットと、このテストのCOPIED_SHA256を新しい値にします"
    ).toBe(COPIED_SHA256)
  })

  it.each([
    ["anti-slop", "rules"],
    ["anti-slop-effect", "effect/rules"]
  ])("%sの全ての規則を、使うか外すかを.oxlintrc.jsonに書く", (plugin, folder) => {
    const config = readFileSync(resolve(REPO_ROOT, ".oxlintrc.json"), "utf8")

    expect(ruleNames(folder).filter((name) => !new RegExp(`^ {4}"${plugin}/${name}": `, "mu").test(config))).toStrictEqual([])
  })

  it("規則が使う@oxlint/pluginsは、oxlintと同じバージョンである", () => {
    const { devDependencies } = Schema.decodeSync(PackageJson)(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))

    expect(devDependencies["@oxlint/plugins"], "package.jsonの@oxlint/pluginsとoxlintを、同じバージョンにします").toBe(
      devDependencies["oxlint"]
    )
  })
})
