import { readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { expect, it } from "vitest"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const PackageJson = Schema.fromJsonString(Schema.Struct({ scripts: Schema.Struct({ "oracle:gaps": Schema.String }) }))

const { scripts } = Schema.decodeSync(PackageJson)(readFileSync(resolve(REPO_ROOT, "package.json"), "utf8"))

const ownedFiles = readdirSync(resolve(REPO_ROOT, "src"), { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".test.ts"))
  .flatMap((file) => readFileSync(resolve(REPO_ROOT, "src", file), "utf8").match(/(?<=\bowns: \[[^\]]*")[^"#]+(?=#)/gu) ?? [])

it("pnpm oracle:gapsは、TanStack Oraclesの法則が受け持つ全てのファイルを変異させる", () => {
  const sources = / --source (\S+)/u.exec(scripts["oracle:gaps"])?.[1]?.split(",")

  expect(ownedFiles.length).toBeGreaterThan(0)
  expect(
    sources?.toSorted(),
    "--sourceに無いファイルの法則は、見分けられない変異があっても数えられません。package.jsonのoracle:gapsの--sourceを、oraclePropertyのownsのファイルと同じにします"
  ).toStrictEqual([...new Set(ownedFiles)].toSorted())
})
