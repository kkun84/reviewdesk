import { describe, expect, it } from "vitest"
import {
  DraftReviewExists,
  FileAccessFailed,
  FixOutdated,
  NotInWorkspace,
  ImportRejected,
  InvalidCommandArguments,
  InvalidCriteria,
  InvalidFindings,
  InvalidManifest,
  InvalidResultFile,
  InvalidTarget,
  MissingApiToken,
  MissingFindings,
  MissingReplyText,
  NoCriteria,
  NotARun,
  NotPostable,
  NoWorkspaceFolder,
  ReviewBoardRequestFailed,
  UnexpectedFailure,
  UnknownFindingsFile
} from "./errors.ts"

describe("エラーの型", () => {
  it.each([
    ["NoWorkspaceFolder", new NoWorkspaceFolder(), {}],
    ["FileAccessFailed", new FileAccessFailed({ path: "a.c", detail: "d" }), { path: "a.c", detail: "d" }],
    ["NoCriteria", new NoCriteria({ folder: "rc" }), { folder: "rc" }],
    ["InvalidTarget", new InvalidTarget({ detail: "d" }), { detail: "d" }],
    ["InvalidCriteria", new InvalidCriteria({ errors: ["e"] }), { errors: ["e"] }],
    ["InvalidManifest", new InvalidManifest({ workDirectory: "w", detail: "d" }), { workDirectory: "w", detail: "d" }],
    ["InvalidFindings", new InvalidFindings({ errors: ["e"], missing: ["m"] }), { errors: ["e"], missing: ["m"] }],
    ["MissingFindings", new MissingFindings({ criteria: ["c"] }), { criteria: ["c"] }],
    ["InvalidCommandArguments", new InvalidCommandArguments({ command: "c", detail: "d" }), { command: "c", detail: "d" }],
    ["NotARun", new NotARun({ file: "r.sarif" }), { file: "r.sarif" }],
    ["UnexpectedFailure", new UnexpectedFailure({ command: "c" }), { command: "c" }],
    ["InvalidResultFile", new InvalidResultFile({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    [
      "ReviewBoardRequestFailed",
      new ReviewBoardRequestFailed({ request: "GET /api/", detail: "d" }),
      { request: "GET /api/", detail: "d" }
    ],
    ["DraftReviewExists", new DraftReviewExists({ reviewRequest: 1 }), { reviewRequest: 1 }],
    ["NotPostable", new NotPostable({ errors: ["e"] }), { errors: ["e"] }],
    ["MissingApiToken", new MissingApiToken({ variable: "V" }), { variable: "V" }],
    ["ImportRejected", new ImportRejected({ file: "r.sarif", detail: "d" }), { file: "r.sarif", detail: "d" }],
    ["MissingReplyText", new MissingReplyText({ notPlanned: true }), { notPlanned: true }],
    ["FixOutdated", new FixOutdated({ file: "a.c" }), { file: "a.c" }],
    ["NotInWorkspace", new NotInWorkspace({ file: "a.c" }), { file: "a.c" }],
    [
      "UnknownFindingsFile",
      new UnknownFindingsFile({ workDirectory: "w", findings: "findings/x.jsonl" }),
      { workDirectory: "w", findings: "findings/x.jsonl" }
    ]
  ])("%sは、catchTagで受けられる名前と、渡した項目を持つ", (tag, error, fields) => {
    expect(error._tag).toBe(tag)
    expect(error).toMatchObject(fields)
  })
})
