import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, beforeEach, expect, it } from "vitest"
import { replaceFile } from "./replace-file.ts"

let folder = ""

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), "reviewdesk-replace-"))
})

afterEach(async () => {
  await rm(folder, { recursive: true, force: true })
})

const encode = (text: string): Uint8Array => new TextEncoder().encode(text)

const NO_SPACE = new Error("ENOSPC: no space left on device")

const writeHalf = async (path: string, data: Uint8Array): Promise<void> => {
  await writeFile(path, data.slice(0, data.length / 2))

  throw NO_SPACE
}

it("書き込みが途中で失敗したら、前の内容を残し、書きかけの一時ファイルを消す", async () => {
  const file = join(folder, "r.sarif")
  await replaceFile(file, encode("前の内容"))

  await expect(replaceFile(file, encode("次の内容"), writeHalf)).rejects.toBe(NO_SPACE)
  expect(await readdir(folder)).toStrictEqual(["r.sarif"])
  expect(await readFile(file, "utf8")).toBe("前の内容")
})
