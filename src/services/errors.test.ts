import { describe, expect, it } from "vitest"
import {
  FileAccessFailed,
  FixOutdated,
  ImportRejected,
  InvalidCommandArguments,
  InvalidFindings,
  InvalidResultFile,
  InvalidTarget,
  MissingReplyText,
  NotARun,
  NotInWorkspace,
  NoWorkspaceFolder,
  UnexpectedFailure
} from "./errors.ts"

describe("エラーの型", () => {
  it.each([
    ["NoWorkspaceFolder", new NoWorkspaceFolder(), {}],
    ["FileAccessFailed", new FileAccessFailed({ path: "a.c", detail: "d" }), { path: "a.c", detail: "d" }],
    ["InvalidTarget", new InvalidTarget({ detail: "d" }), { detail: "d" }],
    ["InvalidFindings", new InvalidFindings({ errors: ["e"] }), { errors: ["e"] }],
    ["InvalidCommandArguments", new InvalidCommandArguments({ command: "c", detail: "d" }), { command: "c", detail: "d" }],
    ["NotARun", new NotARun({ file: "r.sarif" }), { file: "r.sarif" }],
    ["UnexpectedFailure", new UnexpectedFailure({ command: "c" }), { command: "c" }],
    ["InvalidResultFile", new InvalidResultFile({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    ["ImportRejected", new ImportRejected({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    ["MissingReplyText", new MissingReplyText({ notPlanned: true }), { notPlanned: true }],
    ["FixOutdated", new FixOutdated({ file: "a.c" }), { file: "a.c" }],
    ["NotInWorkspace", new NotInWorkspace({ file: "a.c" }), { file: "a.c" }]
  ])("%sは、catchTagで受けられる名前と、渡した項目を持つ", (tag, error, fields) => {
    expect(error._tag).toBe(tag)
    expect(error).toMatchObject(fields)
  })
})
