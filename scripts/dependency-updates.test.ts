import { existsSync, readdirSync, readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { parse } from "yaml"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const COOLDOWN_DAYS = 7

const DAY_SECONDS = 24 * 60 * 60

const Cooldown = Schema.Struct({
  "default-days": Schema.optionalKey(Schema.Finite),
  "semver-major-days": Schema.optionalKey(Schema.Finite),
  "semver-minor-days": Schema.optionalKey(Schema.Finite),
  "semver-patch-days": Schema.optionalKey(Schema.Finite)
}).annotate({
  messageUnexpectedKey:
    "cooldownをincludeやexcludeで絞ると、外れた依存は7日待たずに更新されます。日数でないキーを、dependabot.ymlのcooldownから消します"
})

const Update = Schema.Struct({
  "package-ecosystem": Schema.String,
  directories: Schema.optional(Schema.Array(Schema.String)),
  cooldown: Schema.optional(Schema.Unknown)
})

const Dependabot = Schema.Struct({ updates: Schema.Array(Update) })

const shortestCooldown = (update: typeof Update.Type): number => {
  const cooldown = Schema.decodeSync(Cooldown, { onExcessProperty: "error" })(update.cooldown ?? {})

  return Math.min(cooldown["default-days"] ?? 0, ...Object.values(cooldown))
}

const FlakeLock = Schema.fromJsonString(
  Schema.Struct({ nodes: Schema.Struct({ nixpkgs: Schema.Struct({ locked: Schema.Struct({ lastModified: Schema.Finite }) }) }) })
)

describe("Dependabotの更新", () => {
  const { updates } = Schema.decodeUnknownSync(Dependabot)(parse(read(".github/dependabot.yml")))

  it("どの種類も、公開から7日経つまで更新しない", () => {
    expect(updates.length).toBeGreaterThan(0)
    expect(
      updates.filter((update) => shortestCooldown(update) < COOLDOWN_DAYS).map((update) => update["package-ecosystem"]),
      "乗っ取られたバージョンは、公開から数日で取り下げられることが多いので、すぐには入れません。cooldownのdefault-daysなどの日数を、全て7以上にします"
    ).toStrictEqual([])
  })

  it("GitHub Actionsの更新は、action.ymlのある全てのフォルダを見る", () => {
    const composite = readdirSync(resolve(REPO_ROOT, ".github/actions"), { recursive: true, encoding: "utf8" })
      .map((path) => `.github/actions/${path.replaceAll("\\", "/")}`)
      .filter((path) => existsSync(resolve(REPO_ROOT, path, "action.yml")))
      .map((path) => `/${path}`)

    expect(
      updates.find((update) => update["package-ecosystem"] === "github-actions")?.directories?.toSorted(),
      '"/"が見るのは、.github/workflowsとリポジトリの直下のaction.ymlだけです。他のaction.ymlのあるフォルダを、dependabot.ymlのdirectoriesに並べます'
    ).toStrictEqual(["/", ...composite].toSorted())
  })
})

describe("Nixのパッケージの元(nixpkgs)", () => {
  it("安定版のチャンネルを使う", () => {
    expect(
      read("flake.nix"),
      "unstableや個別のrevでは、開発環境のツールが予告なく大きく変わります。flake.nixのnixpkgsを、nixos-YY.MMの形の安定版のチャンネルにします"
    ).toMatch(/inputs\.nixpkgs\.url = "github:NixOS\/nixpkgs\/nixos-\d{2}\.\d{2}";/u)
  })

  it("7日以上前の版に固定する", () => {
    const { lastModified } = Schema.decodeSync(FlakeLock)(read("flake.lock")).nodes.nixpkgs.locked

    expect(
      (Date.now() / 1000 - lastModified) / DAY_SECONDS,
      "手で動かすnix flake updateは、Dependabotのcooldownを通りません。flake.lockの変更を戻し、Dependabotの更新を待ちます。チャンネルを上げる時は、nix flake lock --override-input nixpkgs github:NixOS/nixpkgs/<新しいチャンネルの、7日以上前のコミット> で固定します"
    ).toBeGreaterThanOrEqual(COOLDOWN_DAYS)
  })
})
