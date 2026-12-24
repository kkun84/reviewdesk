import { differs, pass } from "@tanstack/oracles"
import { Result } from "effect"
import * as fc from "fast-check"
import { assert, describe, expect, it } from "vitest"
import { observeOutcome, oracleProperty } from "../layers/test/oracles.ts"
import { checkedRun } from "../layers/test/runs.ts"
import { assemble, guidBytesFor, planArtifacts, type AssembleCriterion, type Subject } from "./assemble.ts"
import type { DiffSpec } from "./diff-spec.ts"
import type { FindingDraft } from "./findings.ts"
import type { DiffChange } from "./review-run.ts"

const RUN_GUID = "2a2a2a2a-2a2a-4a2a-aa2a-2a2a2a2a2a2a"
const GUID = "2b2b2b2b-2b2b-4b2b-ab2b-2b2b2b2b2b2b"
const GUID_BYTES = [...Array.from({ length: 16 }, () => 0x2a), ...Array.from({ length: 16 }, () => 0x2b)]
const TOOL = { name: "reviewdesk", version: "0.1.0" }
const START_TIME = "2026-12-11T08:13:00.000Z"

const STATUSES = ["added", "deleted", "modified", "renamed"] as const

interface RawDiff {
  readonly changes: ReadonlyArray<(typeof STATUSES)[number]>
  readonly findings: ReadonlyArray<{ readonly file: number }>
}

const rawDiff: fc.Arbitrary<RawDiff> = fc.record({
  changes: fc.array(fc.constantFrom(...STATUSES), { minLength: 1, maxLength: 4 }),
  findings: fc.array(fc.record({ file: fc.nat(5) }), { maxLength: 5 })
})

const pathsOf = (status: (typeof STATUSES)[number], at: number): DiffChange => {
  if (status === "added") return { status, before: null, after: `f${at}.c` }

  if (status === "deleted") return { status, before: `f${at}.c`, after: null }

  return { status, before: status === "renamed" ? `old${at}.c` : `f${at}.c`, after: `f${at}.c` }
}

interface Case {
  readonly subject: Subject
  readonly drafts: ReadonlyArray<FindingDraft>
}

const toCase = (raw: RawDiff): Case => {
  const changes = raw.changes.map((status, at) => pathsOf(status, at))

  return {
    subject: {
      kind: "diff",
      folders: { before: "v1", after: "v2" },
      changesFile: "changes.json",
      spec: {
        before: { label: "main", revision: { repositoryUri: "https://github.com/example/app.git", revisionId: "a1b2c3d" } },
        after: { folder: "v2" },
        changes
      }
    },
    drafts: raw.findings.map((finding, at) => ({
      ruleId: "review-criteria/naming.md",
      level: "warning",
      message: "m",
      location: { side: "after", path: `f${finding.file}.c` },
      region: { startLine: 1 },
      source: `findings[${at}]`
    }))
  }
}

const keptModel = ({ subject, drafts }: Case): ReadonlyArray<string> => {
  const changes = subject.kind === "diff" ? subject.spec.changes : []
  const kept = new Set<string>()

  for (const draft of drafts) {
    kept.add(`after/${draft.location.path}`)
    const change = changes.find((candidate) => candidate.after === draft.location.path)

    for (const pairSide of ["before", "after"] as const) {
      const path = change?.[pairSide]

      if (path !== undefined && path !== null) kept.add(`${pairSide}/${path}`)
    }
  }

  return [...kept].toSorted()
}

oracleProperty(
  {
    id: "assemble/kept-artifacts",
    law: {
      statement:
        "指摘が付いたファイルのスナップショットを残し、そのファイルが変更の一覧にあれば、変更前と変更後の両側を残す。指摘の無いファイルは残さない",
      authority: "要件FUNC-RUN-VIEW(レビュー時点のコードを指摘とともに見る)と、標本src/core/samples/diff.reviewdesk.sarif",
      limits: "パスを指定したレビュー(側の無いもの)と、copiedが同じ変更前のファイルを共有する場合は単体テストで確かめる"
    },
    owns: ["src/core/assemble.ts#planArtifacts"],
    histories: {
      arbitrary: rawDiff,
      runs: 150,
      fixedSeeds: [21],
      states: ["changed-file-finding", "unchanged-file-finding"],
      constructed: [
        {
          name: "変更したファイルの変更後だけに指摘",
          enters: ["changed-file-finding"],
          build: () => ({ changes: ["modified"], findings: [{ file: 0 }] })
        },
        {
          name: "変更していないファイルに指摘",
          enters: ["unchanged-file-finding"],
          build: () => ({ changes: ["modified"], findings: [{ file: 3 }] })
        }
      ]
    },
    resolve: toCase,
    model: keptModel,
    driver: (plan, observe) => {
      const changes = plan.subject.kind === "diff" ? plan.subject.spec.changes : []

      for (const draft of plan.drafts) {
        const touched = changes.some((change) => change.after === draft.location.path)
        observe("reach", touched ? "changed-file-finding" : "unchanged-file-finding")
      }

      observeOutcome(observe, "kept", () =>
        planArtifacts(plan.subject, plan.drafts).needs.map((need) => `${need.location.side}/${need.location.path}`)
      )
    },
    check: (_plan, observations, expected) =>
      differs("kept", "kept artifacts", observations.find((entry) => entry.checkpoint === "kept")?.value, expected) ?? pass
  },
  [
    {
      name: "指摘のある側だけを残した答え",
      law: "kept artifacts",
      history: { constructed: "変更したファイルの変更後だけに指摘" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "kept" ? { ...entry, value: ["after/f0.c"] } : entry))
    },
    {
      name: "変更していないファイルを残さない答え",
      law: "kept artifacts",
      history: { constructed: "変更していないファイルに指摘" },
      corrupt: (trace) => trace.map((entry) => (entry.checkpoint === "kept" ? { ...entry, value: [] } : entry))
    }
  ]
)

const rule = { id: "review-criteria/naming.md", shortDescription: "命名", fullDescription: "名前が役割を表すかを見る。" }
const document = { ruleId: "review-criteria/naming.md", body: "# 命名\n" }
const criteria: ReadonlyArray<AssembleCriterion> = [{ rule, document, completed: true }]

const draft = (location: FindingDraft["location"], source = "findings[0]", ruleId?: string): FindingDraft => ({
  ...(ruleId === undefined ? {} : { ruleId }),
  level: "error",
  message: "m",
  location,
  region: { startLine: 2 },
  source
})

const folderDiff = (changes: DiffSpec["changes"]): Subject => ({
  kind: "diff",
  folders: { before: "v1", after: "v2" },
  changesFile: "changes.json",
  spec: { before: { folder: "v1" }, after: { folder: "v2" }, changes }
})

describe("planArtifacts", () => {
  it("パスを指定したレビューでは、指摘のあるファイルを、ワークスペースから読んでスナップショットにする", () => {
    const plan = planArtifacts({ kind: "paths", targets: [{ path: "src", directory: true }] }, [
      draft({ side: undefined, path: "src/b.c" }, "a", rule.id),
      draft({ side: undefined, path: "lib/a.c" }, "b", rule.id),
      draft({ side: undefined, path: "src/b.c" }, "c", rule.id)
    ])

    expect(plan).toStrictEqual({
      needs: [
        { location: { side: undefined, path: "lib/a.c" }, file: "lib/a.c", sources: ["b"] },
        { location: { side: undefined, path: "src/b.c" }, file: "src/b.c", sources: ["a", "c"] }
      ],
      findingAt: [1, 0, 1],
      pairs: []
    })
  })

  it("差分のレビューでは、状態のフォルダから読み、変更の両側を組にする", () => {
    const subject: Subject = {
      kind: "diff",
      folders: { before: "base", after: "" },
      changesFile: "changes.json",
      spec: {
        before: { label: "main", revision: { repositoryUri: "https://github.com/example/app.git", revisionId: "a1b2c3d" } },
        after: { folder: "" },
        changes: [
          { status: "renamed", before: "old.c", after: "new.c" },
          { status: "copied", before: "old.c", after: "copy.c" }
        ]
      }
    }

    const plan = planArtifacts(subject, [draft({ side: "after", path: "new.c" }, "findings[0]", rule.id)])
    expect(plan.needs.map((need) => [need.file, need.location.side, need.sources])).toStrictEqual([
      ["new.c", "after", ["findings[0]", "changes.json: changes[0]"]],
      ["base/old.c", "before", ["changes.json: changes[0]"]]
    ])
    expect(plan.pairs).toStrictEqual([{ status: "renamed", before: 1, after: 0 }])
  })

  it("変更の組を、変更後のファイルの添字の順に並べる", () => {
    const subject = folderDiff([
      { status: "modified", before: "a.c", after: "a.c" },
      { status: "modified", before: "b.c", after: "b.c" }
    ])

    const plan = planArtifacts(subject, [
      draft({ side: "after", path: "b.c" }, "findings[0]", rule.id),
      draft({ side: "after", path: "a.c" }, "findings[1]", rule.id)
    ])

    expect(plan.pairs).toStrictEqual([
      { status: "modified", before: 2, after: 0 },
      { status: "modified", before: 3, after: 1 }
    ])
  })

  it("copiedの変更後に指摘があれば、コピー元と組にする", () => {
    const subject = folderDiff([
      { status: "modified", before: "a.c", after: "a.c" },
      { status: "copied", before: "a.c", after: "b.c" }
    ])

    const plan = planArtifacts(subject, [draft({ side: "after", path: "b.c" }, "findings[0]", rule.id)])
    expect(plan.needs.map((need) => need.location)).toStrictEqual([
      { side: "after", path: "b.c" },
      { side: "before", path: "a.c" }
    ])
    expect(plan.pairs).toStrictEqual([{ status: "copied", before: 1, after: 0 }])
  })
})

describe("assemble", () => {
  it("読んだスナップショットの中身を結果に入れ、指摘をその添字につなぐ", () => {
    const subject: Subject = { kind: "paths", targets: [{ path: "src", directory: true }] }
    const drafts = [draft({ side: undefined, path: "src/b.c" }, "findings[0]", rule.id)]
    const plan = planArtifacts(subject, drafts)

    const run = assemble({
      tool: TOOL,
      startTime: START_TIME,
      endTime: "2026-12-11T08:20:00.000Z",
      criteria: [{ rule, document, completed: false }],
      subject,
      plan,
      loaded: plan.needs.map((need) => Object.assign({ contents: "int main(void);\n" }, need)),
      findings: drafts,
      guidBytes: GUID_BYTES,
      files: ["src/b.c", "src/a.c", "src/b.c"]
    })

    expect(run).toStrictEqual(
      Result.succeed(
        checkedRun({
          kind: "paths",
          targets: [{ path: "src", directory: true }],
          files: ["src/a.c", "src/b.c"],
          guid: RUN_GUID,
          tool: TOOL,
          startTime: START_TIME,
          endTime: "2026-12-11T08:20:00.000Z",
          successful: false,
          rules: [rule],
          criteria: { folder: "", documents: [document], unfinished: [rule.id] },
          artifacts: [{ side: undefined, path: "src/b.c", contents: "int main(void);\n" }],
          findings: [{ guid: GUID, ruleId: rule.id, level: "error", message: "m", artifactIndex: 0, region: { startLine: 2 }, replies: [] }]
        })
      )
    )
  })

  it("観点を使わないレビューでは、rulesを空にし、指摘にruleIdを付けず、修正案を残す", () => {
    const subject: Subject = { kind: "paths", targets: [{ path: "src", directory: true }] }
    const fix = { description: "消す。", lines: [] }
    const drafts = [{ ...draft({ side: undefined, path: "src/b.c" }), fix }]
    const plan = planArtifacts(subject, drafts)

    const run = assemble({
      tool: TOOL,
      startTime: START_TIME,
      endTime: "2026-12-11T08:20:00.000Z",
      subject,
      plan,
      loaded: plan.needs.map((need) => Object.assign({ contents: "int main(void);\n" }, need)),
      findings: drafts,
      guidBytes: GUID_BYTES,
      files: ["src/b.c"]
    })

    expect(run).toStrictEqual(
      Result.succeed(
        checkedRun({
          kind: "paths",
          targets: [{ path: "src", directory: true }],
          files: ["src/b.c"],
          guid: RUN_GUID,
          tool: TOOL,
          startTime: START_TIME,
          endTime: "2026-12-11T08:20:00.000Z",
          successful: true,
          rules: [],
          artifacts: [{ side: undefined, path: "src/b.c", contents: "int main(void);\n" }],
          findings: [{ guid: GUID, level: "error", message: "m", artifactIndex: 0, region: { startLine: 2 }, fix, replies: [] }]
        })
      )
    )
  })

  it("結果のguidと指摘のguidに、乱数のバイトを16バイトずつ順に使う", () => {
    expect([guidBytesFor(0), guidBytesFor(2)]).toStrictEqual([16, 48])
  })
})

describe("assembleの差分", () => {
  it("差分のレビューでは、状態と組を結果に書く", () => {
    const subject: Subject = {
      kind: "diff",
      folders: { before: "v1", after: "v2" },
      changesFile: "changes.json",
      spec: {
        before: { folder: "v1", label: "変更前" },
        after: { folder: "v2" },
        changes: [
          { status: "added", before: null, after: "n.c" },
          { status: "renamed", before: "a.c", after: "gone.c" },
          { status: "deleted", before: "gone.c", after: null },
          { status: "renamed", before: "c.c", after: "b.c" }
        ]
      }
    }

    const drafts = [draft({ side: "after", path: "n.c" }, "findings[0]", rule.id)]
    const plan = planArtifacts(subject, drafts)

    const run = Result.getOrThrow(
      assemble({
        tool: TOOL,
        startTime: START_TIME,
        endTime: "2026-12-11T08:20:00.000Z",
        criteria,
        subject,
        plan,
        loaded: plan.needs.map((need) => Object.assign({ contents: "" }, need)),
        findings: drafts,
        guidBytes: GUID_BYTES,
        files: ["ignored.c"]
      })
    )

    expect(run).toMatchObject({
      kind: "diff",
      successful: true,
      diff: {
        before: { folder: "v1", label: "変更前" },
        after: { folder: "v2" },
        changes: [
          { status: "renamed", before: "c.c", after: "b.c" },
          { status: "deleted", before: "gone.c", after: null },
          { status: "renamed", before: "a.c", after: "gone.c" },
          { status: "added", before: null, after: "n.c" }
        ],
        pairs: [{ status: "added", before: null, after: 0 }]
      }
    })
    assert(run.kind === "diff")
    expect(Object.keys(run)).not.toContain("files")
    expect(Object.keys(run.diff)).toStrictEqual(["before", "after", "changes", "pairs"])
  })
})
