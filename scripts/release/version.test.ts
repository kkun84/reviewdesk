import { readFileSync } from "node:fs"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { prereleaseVersion } from "./version.ts"

const PackageJson = Schema.fromJsonString(Schema.Struct({ version: Schema.String }))

describe("プレリリースのバージョン", () => {
  it("パッチをmainのコミットの数にする", () => {
    expect(prereleaseVersion("0.1.0", 49)).toBe("0.1.49")
    expect(prereleaseVersion("2.13.0", 1)).toBe("2.13.1")
  })

  it.each(["0.2.0", "1.0.0"])("偶数のマイナー(%s)は安定版の番号なので拒む", (version) => {
    expect(() => prereleaseVersion(version, 49)).toThrow("奇数")
  })

  it.each(["0.1.3", "0.1", "0.1.0-beta.1", "01.1.0"])("パッチが0でない形(%s)は拒む", (version) => {
    expect(() => prereleaseVersion(version, 49)).toThrow("パッチを0")
  })

  it.each([0, -1, Number.NaN, 1.5])("コミットの数(%s)が1以上の整数でなければ拒む", (count) => {
    expect(() => prereleaseVersion("0.1.0", count)).toThrow("数えられません")
  })

  it("package.jsonのversionから作れる", () => {
    const { version } = Schema.decodeSync(PackageJson)(readFileSync(new URL("../../package.json", import.meta.url), "utf8"))
    expect(prereleaseVersion(version, 1)).toMatch(/^\d+\.\d+\.1$/u)
  })
})
