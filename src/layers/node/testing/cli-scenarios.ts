import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { Result } from "effect"
import { createReply } from "../../../core/finding-response.ts"
import { reviewRun, type Finding, type ReviewRun } from "../../../core/review-run.ts"
import { mapFindings } from "../../test/runs.ts"
import { renderSarif } from "../../../core/write-run.ts"
import { main, type CliCommand } from "../cli.ts"

type CliRun = Awaited<ReturnType<typeof main>>

interface Workspace {
  readonly root: string
  readonly write: (files: Readonly<Record<string, string | Uint8Array>>) => Promise<void>
  readonly cli: (...argv: ReadonlyArray<string>) => ReturnType<typeof main>
}

const CRITERION = "---\nshortDescription: 命名\nfullDescription: 名前を見る。\n---\n# 命名\n"

export const inWorkspace = async <A>(use: (workspace: Workspace) => Promise<A>): Promise<A> => {
  const root = await mkdtemp(join(tmpdir(), "reviewdesk-cli-"))

  const write = async (files: Readonly<Record<string, string | Uint8Array>>): Promise<void> => {
    await Promise.all(
      Object.entries(files).map(async ([path, content]) => {
        await mkdir(dirname(join(root, path)), { recursive: true })
        await writeFile(join(root, path), content)
      })
    )
  }

  try {
    await write({ "rc/naming.md": CRITERION, "src/a.c": "int a;\n" })

    return await use({ root, write, cli: (...argv) => main(argv, root, "0.0.0") })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
}

const HISTORY = ".review-history/20261213-073503-e688.reviewdesk.sarif"

const GUID = "00000000-0000-4000-8000-000000000000"

const WARNING: Finding = {
  guid: GUID,
  ruleId: "rc/naming.md",
  level: "warning",
  message: "名前から用途が分からない。",
  document: { kind: "compared", status: "added", before: null, current: { path: "src/a.c", contents: "int a;\n" } },
  region: { startLine: 1 },
  replies: []
}

const diffRun: ReviewRun = Result.getOrThrow(
  reviewRun({
    guid: "5f0c6f1e-8d2b-4c3a-9e7d-1a2b3c4d5e6f",
    tool: { name: "reviewdesk", version: "0.1.0" },
    startTime: "2026-12-13T07:35:03.000Z",
    endTime: "2026-12-13T07:40:00.000Z",
    successful: true,
    rules: [{ id: "rc/naming.md", shortDescription: "命名", fullDescription: "名前を見る。" }],
    criteria: { folder: "", documents: [{ ruleId: "rc/naming.md", body: CRITERION }], unfinished: [] },
    findings: [WARNING],
    kind: "diff",
    diff: {
      before: { revision: { repositoryUri: "svn://example/repo", revisionId: "10" } },
      after: { folder: "" },
      changes: [{ status: "added", before: null, after: "src/a.c" }]
    }
  })
)

const DIFF_RESULT = renderSarif(diffRun)

const dismissed = Result.getOrThrow(
  createReply({
    id: "0f8fad5b-d9cb-469f-a165-70867728950e",
    time: "2026-12-12T00:00:00.000Z",
    author: { name: "suzuki", kind: "person" },
    action: "dismiss",
    text: "仕様どおり。"
  })
)

const richResult = renderSarif(
  mapFindings(diffRun, (finding) => ({ ...finding, fix: { description: "名前を変える", lines: ["int count;"] }, replies: [dismissed] }))
)

export interface Scenario {
  readonly command: CliCommand
  readonly label: string
  readonly exitCode: 0 | 1 | 2
  readonly run: (workspace: Workspace) => Promise<CliRun>
}

const NO_FILE = "missing.sarif"

const agentReply = async (workspace: Workspace, state: string, message: string): Promise<CliRun> => {
  await workspace.write({ [HISTORY]: DIFF_RESULT })

  return workspace.cli("reply", "--result", HISTORY, "--finding", GUID, "--author", "Copilot", "--state", state, "--message", message)
}

export const SCENARIOS: ReadonlyArray<Scenario> = [
  {
    command: "validate",
    label: "指摘ファイルを検証する",
    exitCode: 0,
    run: async (workspace) => {
      await workspace.write({
        "f.json": JSON.stringify({ findings: [{ file: "src/a.c", startLine: 1, message: "m" }] })
      })

      return workspace.cli("validate", "--target", "src", "--findings", "f.json")
    }
  },
  {
    command: "validate",
    label: "指摘の行番号がファイルの範囲外",
    exitCode: 1,
    run: async (workspace) => {
      await workspace.write({
        "f.json": JSON.stringify({ findings: [{ file: "src/a.c", startLine: 99, message: "m" }] })
      })

      return workspace.cli("validate", "--target", "src", "--findings", "f.json")
    }
  },
  { command: "validate", label: "引数が無い", exitCode: 2, run: (workspace) => workspace.cli("validate") },
  {
    command: "save",
    label: "レビュー結果を保存する",
    exitCode: 0,
    run: async (workspace) => {
      await workspace.write({
        "f.json": JSON.stringify({
          criterion: { file: "rc/naming.md" },
          findings: [{ file: "src/a.c", startLine: 1, message: "m" }]
        })
      })

      return workspace.cli("save", "--target", "src", "--findings", "f.json")
    }
  },
  {
    command: "save",
    label: "指摘ファイルが無い",
    exitCode: 1,
    run: (workspace) => workspace.cli("save", "--target", "src", "--findings", "missing.json")
  },
  { command: "save", label: "引数が無い", exitCode: 2, run: (workspace) => workspace.cli("save") },
  {
    command: "findings",
    label: "対応の付いた指摘の一覧を読む",
    exitCode: 0,
    run: async (workspace) => {
      await workspace.write({ [HISTORY]: richResult })

      return workspace.cli("findings", "--result", HISTORY)
    }
  },
  { command: "findings", label: "結果ファイルが無い", exitCode: 1, run: (workspace) => workspace.cli("findings", "--result", NO_FILE) },
  { command: "findings", label: "引数が無い", exitCode: 2, run: (workspace) => workspace.cli("findings") },
  {
    command: "reply",
    label: "指摘に返信して完了にする",
    exitCode: 0,
    run: (workspace) => agentReply(workspace, "completed", "直した。")
  },
  {
    command: "reply",
    label: "エージェントが予定なしにしようとする",
    exitCode: 1,
    run: (workspace) => agentReply(workspace, "not_planned", "不要")
  },
  { command: "reply", label: "引数が無い", exitCode: 2, run: (workspace) => workspace.cli("reply") }
]
