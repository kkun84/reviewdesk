import { describe, expect, it } from "vitest"
import { useTempDir } from "../shared/temp-dir.ts"
import { run } from "./cli.ts"

const dir = useTempDir("doc-size-")
const policy = { limits: new Map([["docs/design.md", 6]]), unlimited: [/^examples\//u] }

describe("run", () => {
  it("accepts a document whose size in bytes equals its limit", () => {
    dir.write("docs/design.md", "設計")
    expect(run(dir.root(), policy)).toEqual({ output: "doc-size: no violations found\n", exitCode: 0 })
  })

  it("rejects a document over its limit and says where to write instead", () => {
    dir.write("docs/design.md", "設計。")
    const { output, exitCode } = run(dir.root(), policy)
    expect(exitCode).toBe(1)
    expect(output).toContain("docs/design.md: 9 bytes, 3 over the limit of 6\n")
    expect(output).toContain("プルリクエストの説明")
  })

  it.each(["CLAUDE.md", "docs/decisions.md", ".github/copilot-instructions.md", ".cursor/rules/style.mdc", "docs/NOTES.MD"])(
    "rejects %s, which has no limit",
    (path) => {
      dir.write("docs/design.md")
      dir.write(path)
      const { output, exitCode } = run(dir.root(), policy)
      expect(exitCode).toBe(1)
      expect(output).toContain(`${path}: new document without a size limit\n`)
    }
  )

  it("ignores documents that the policy leaves unlimited and files that are not documents", () => {
    dir.write("docs/design.md")
    dir.write("examples/README.md", "a long sample document")
    dir.write("src/a.ts", "export const a = 1\n")
    expect(run(dir.root(), policy).exitCode).toBe(0)
  })

  it("rejects a limit for a document that was deleted", () => {
    const { output, exitCode } = run(dir.root(), policy)
    expect(exitCode).toBe(1)
    expect(output).toContain("docs/design.md: has a size limit but does not exist\n")
  })
})
