import { posix, win32 } from "node:path"
import { describe, expect, it } from "vitest"
import { inputPath, workspacePath } from "./cli-paths.ts"

const SHARE = "\\\\server\\share\\repo"

describe("inputPathとworkspacePath", () => {
  it.each([
    [SHARE, "//server/share/repo/rc/r.md", "rc/r.md"],
    [SHARE, "\\\\SERVER\\share\\repo\\rc\\r.md", "rc/r.md"],
    [SHARE, "//server/share/rules/r.md", "//server/share/rules/r.md"],
    [SHARE, "C:\\Temp\\f.json", "C:/Temp/f.json"],
    ["C:\\work\\app", "\\\\server\\share\\rules\\r.md", "//server/share/rules/r.md"],
    ["C:\\work\\app", "c:/work/app/rc/r.md", "rc/r.md"],
    ["C:\\work\\app", "..\\r.md", "C:/work/r.md"]
  ])("Windowsの%sから見た%sを、%sにする", (cwd, path, expected) => {
    expect(inputPath(cwd, path, win32)).toBe(expected)
  })

  it("Linuxでは、先頭の//を/として扱う", () => {
    expect(inputPath("/work/app", "//work/app/rc/r.md", posix)).toBe("rc/r.md")
    expect(inputPath("/work/app", "//tmp/a/f.json", posix)).toBe("/tmp/a/f.json")
  })

  it("共有フォルダにあるワークスペースの中のパスを、相対パスにする", () => {
    expect(workspacePath(SHARE, "//server/share/repo/src", win32)).toBe("src")
  })
})
