import { describe, expect, it } from "vitest"
import { checkCommands, checkNpmrc, checkPackageJson, checkWorkspace } from "./rule.ts"

const valid = [
  "minimumReleaseAge: 10080",
  "engineStrict: true",
  "trustPolicy: no-downgrade",
  "blockExoticSubdeps: true",
  "allowBuilds:",
  '  "@vscode/vsce-sign": false'
].join("\n")

describe("checkWorkspace", () => {
  it("overridesのバージョンが完全に固定されていなければ指摘する", () => {
    expect(checkWorkspace(`${valid}\noverrides:\n  "a>b": 1.0.0\n  c: ">=2.0.0"`)).toStrictEqual([
      'pnpm-workspace.yaml: overrides c must be an exact version, not ">=2.0.0", because a range can bring in an unreviewed release when the lockfile is rebuilt'
    ])
  })

  it("必須の設定が揃っていれば通す", () => {
    expect(checkWorkspace(valid)).toStrictEqual([])
  })

  it("必須の設定が無ければ指摘する", () => {
    expect(checkWorkspace("")).toHaveLength(4)
  })

  it("minimumReleaseAgeを緩めたら指摘する", () => {
    expect(checkWorkspace(valid.replace("10080", "10079"))).toStrictEqual([
      "pnpm-workspace.yaml: minimumReleaseAge must be >= 10080, because most hijacked releases are taken down within days"
    ])
  })

  it("公開からの日数の決まりに例外を作ったら指摘する", () => {
    expect(checkWorkspace(`${valid}\nminimumReleaseAgeExclude:\n  - "@mizchi/mutator@0.5.8"`)).toStrictEqual([
      "pnpm-workspace.yaml: minimumReleaseAgeExclude is not allowed"
    ])
  })

  it("許可していないパッケージのビルドを指摘する", () => {
    expect(checkWorkspace(`${valid}\n  esbuild: true`)).toStrictEqual(["pnpm-workspace.yaml: allowBuilds must not enable esbuild"])
  })
})

describe("checkPackageJson", () => {
  const engines = { node: "^24.1.0" }

  it("pnpmの設定があれば指摘する", () => {
    expect(checkPackageJson(JSON.stringify({ engines, pnpm: {} }), "24.1.0")).toHaveLength(1)
    expect(checkPackageJson(JSON.stringify({ engines, name: "x" }), "24.1.0")).toStrictEqual([])
  })

  it.each([{ node: "24.1.0" }, { node: "^24.0.0" }, { node: ">=24.1.0" }, {}])(
    "engines(%j)のnodeが、.node-versionを下限にした^の範囲でなければ指摘する",
    (wrong) => {
      expect(checkPackageJson(JSON.stringify({ engines: wrong }), "24.1.0")).toStrictEqual([
        expect.stringContaining('engines.node must be "^24.1.0"')
      ])
    }
  )

  it("依存のバージョンが完全に固定されていなければ指摘する", () => {
    const source = JSON.stringify({
      engines,
      dependencies: { a: "1.2.3", b: "^1.2.3" },
      devDependencies: { c: "1.0.0-beta.1", d: "~2.0.0", e: "latest" },
      optionalDependencies: { f: "3.0.0+build.5" },
      peerDependencies: { g: "^4.0.0" }
    })

    expect(checkPackageJson(source, "24.1.0")).toStrictEqual([
      'package.json: dependencies b must be an exact version, not "^1.2.3", because a range can bring in an unreviewed release when the lockfile is rebuilt',
      'package.json: devDependencies d must be an exact version, not "~2.0.0", because a range can bring in an unreviewed release when the lockfile is rebuilt',
      'package.json: devDependencies e must be an exact version, not "latest", because a range can bring in an unreviewed release when the lockfile is rebuilt'
    ])
  })
})

describe("checkNpmrc", () => {
  it("方針の設定の上書きを指摘する", () => {
    expect(checkNpmrc("minimum-release-age=0\nregistry=https://example.com")).toHaveLength(1)
  })
})

describe("checkCommands", () => {
  it("設定を上書きするオプションを行番号付きで指摘する", () => {
    expect(checkCommands("ci.yml", "run: pnpm install\nrun: pnpm install --config.minimumReleaseAge=0")).toStrictEqual([
      "ci.yml:2: --config.minimumReleaseAge overrides the pnpm supply-chain policy"
    ])
  })

  it("lockfileを無視するインストールを指摘する", () => {
    expect(checkCommands("ci.yml", "pnpm install --no-frozen-lockfile")).toHaveLength(1)
  })

  it("似た名前の別のオプションは指摘しない", () => {
    expect(checkCommands("ci.yml", "pnpm install --frozen-lockfile")).toStrictEqual([])
  })
})
