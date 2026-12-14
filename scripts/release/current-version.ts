import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { Schema } from "effect"
import { prereleaseVersion } from "./version.ts"

const Manifest = Schema.fromJsonString(Schema.Struct({ name: Schema.String, version: Schema.String }))

const git = (cwd: URL, ...args: ReadonlyArray<string>): string => execFileSync("git", args, { cwd, encoding: "utf8" }).trim()

export const readManifest = (root: URL): { readonly name: string; readonly version: string } =>
  Schema.decodeSync(Manifest)(readFileSync(new URL("package.json", root), "utf8"))

export const currentVersion = (root: URL): string => {
  if (git(root, "rev-parse", "--is-shallow-repository") === "true") {
    throw new Error("履歴が浅いので、コミットの数からバージョンを決められません。git fetch --unshallowで全部の履歴を取ってから動かします")
  }

  return prereleaseVersion(readManifest(root).version, Number(git(root, "rev-list", "--count", "--first-parent", "HEAD")))
}
