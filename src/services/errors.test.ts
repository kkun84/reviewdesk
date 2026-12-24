import { describe, expect, it } from "vitest"
import {
  FileAccessFailed,
  ImportRejected,
  InvalidFindings,
  InvalidResultFile,
  InvalidTarget,
  MissingReplyText,
  NotARun,
  WrongWorkspace
} from "./errors.ts"

describe("エラーの型", () => {
  it.each([
    ["FileAccessFailed", new FileAccessFailed({ path: "a.c", detail: "d" }), { path: "a.c", detail: "d" }],
    ["InvalidTarget", new InvalidTarget({ detail: "d" }), { detail: "d" }],
    ["InvalidFindings", new InvalidFindings({ errors: ["e"] }), { errors: ["e"] }],
    ["NotARun", new NotARun({ file: "r.sarif" }), { file: "r.sarif" }],
    ["InvalidResultFile", new InvalidResultFile({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    ["ImportRejected", new ImportRejected({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    ["MissingReplyText", new MissingReplyText({ notPlanned: true }), { notPlanned: true }],
    ["WrongWorkspace", new WrongWorkspace({ folder: "packages/app" }), { folder: "packages/app" }]
  ])("%sは、catchTagで受けられる名前と、渡した項目を持つ", (tag, error, fields) => {
    expect(error._tag).toBe(tag)
    expect(error).toMatchObject(fields)
  })
})
