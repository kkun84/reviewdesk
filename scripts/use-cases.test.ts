import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import {
  ALLOWED_RESPONSE_ACTIONS,
  FINDING_STATES,
  RESPONSE_ACTION_KINDS,
  TEXT_REQUIRED_ACTIONS,
  type FindingState
} from "../src/core/finding-response.ts"
import { ACTORS, SURFACE_ACTORS, SURFACES, USE_CASES, type Actor, type Surface, type UseCaseId } from "../src/core/use-cases.ts"
import { COMMAND_USE_CASES, RESPONSE_COMMANDS } from "../src/entrypoints/extension/command-use-cases.ts"
import { CLI_USE_CASES, COMMANDS } from "../src/layers/node/cli.ts"

const REPO_ROOT = resolve(import.meta.dirname, "..")

const read = (path: string): string => readFileSync(resolve(REPO_ROOT, path), "utf8")

const MenuItem = Schema.Struct({ command: Schema.String, when: Schema.optional(Schema.String) })

const PackageJson = Schema.fromJsonString(
  Schema.Struct({
    contributes: Schema.Struct({
      commands: Schema.Array(Schema.Struct({ command: Schema.String, enablement: Schema.optional(Schema.String) })),
      menus: Schema.Record(Schema.String, Schema.Array(MenuItem))
    })
  })
)

const { contributes } = Schema.decodeSync(PackageJson)(read("package.json"))

const THREAD_MENUS = ["comments/commentThread/context", "comments/commentThread/title"]

const clauseHolds = (clause: string, context: Readonly<Record<string, string>>): boolean => {
  const equal = /^(\S+) == (\S+)$/.exec(clause)

  if (equal !== null) return context[equal[1] ?? ""] === equal[2]

  const matched = /^(\S+) =~ \/(.*)\/$/.exec(clause)

  if (matched !== null) return new RegExp(matched[2] ?? "").test(context[matched[1] ?? ""] ?? "")

  return expect.fail(`読めないwhen句です: ${clause}`)
}

const whenHolds = (when: string, context: Readonly<Record<string, string>>): boolean =>
  when.split(" && ").every((clause) => clauseHolds(clause.trim(), context))

const THREAD_CONTEXTS = (state: FindingState): ReadonlyArray<string> => [state, `${state} inWorkspace`, `${state} inWorkspace fixable`]

const menuCommands = (menu: string) => contributes.menus[menu] ?? []

const shownOnThread = (command: string, thread: string): boolean =>
  THREAD_MENUS.some((menu) =>
    menuCommands(menu).some(
      (item) => item.command === command && whenHolds(item.when ?? "", { commentController: "reviewdesk", commentThread: thread })
    )
  )

const shownOnComment = (comment: string): ReadonlyArray<string> =>
  menuCommands("comments/comment/title")
    .filter((item) => whenHolds(item.when ?? "", { commentController: "reviewdesk", comment }))
    .map((item) => item.command)

const ENABLEMENTS = Object.fromEntries(
  contributes.commands.flatMap((entry) => (entry.enablement === undefined ? [] : [[entry.command, entry.enablement]]))
)

describe("VS Codeのコマンドとユースケース", () => {
  const registered = Object.keys(COMMAND_USE_CASES)

  it("package.jsonのコマンドは、ユースケースを決めて登録するコマンドと過不足なく同じ", () => {
    expect(contributes.commands.map((entry) => entry.command).toSorted()).toStrictEqual(registered.toSorted())
  })

  it.each(FINDING_STATES.flatMap((state) => THREAD_CONTEXTS(state).map((thread) => [thread, state] as const)))(
    "指摘のスレッド(%s)には、その状態で許される対応のボタンだけを出す",
    (thread, state) => {
      const shown = RESPONSE_ACTION_KINDS.filter((action) => shownOnThread(RESPONSE_COMMANDS[action], thread))

      expect(shown).toStrictEqual(
        RESPONSE_ACTION_KINDS.filter((action) => ALLOWED_RESPONSE_ACTIONS[state].some((allowed) => allowed === action))
      )
    }
  )

  it("返信の見出しには、編集できる返信にだけ「編集」を出し、編集の欄には「保存」を先に、「キャンセル」を後に並べる", () => {
    expect([shownOnComment("editable"), shownOnComment("")]).toStrictEqual([["reviewdesk.editReply"], []])
    expect(menuCommands("comments/comment/context").map((item) => item.command)).toStrictEqual([
      "reviewdesk.saveReply",
      "reviewdesk.cancelEdit"
    ])
  })

  it("文が必要な対応のコマンドだけを、返信の欄が空なら押せなくし、他に押せなくする条件は付けない", () => {
    expect(ENABLEMENTS).toStrictEqual(
      Object.fromEntries(TEXT_REQUIRED_ACTIONS.map((action) => [RESPONSE_COMMANDS[action], "!commentIsEmpty"]))
    )
  })
})

const surfacesOf = (id: UseCaseId): ReadonlyArray<Surface> => USE_CASES[id].surfaces

const SKILLS = ["skills/reviewdesk-record/SKILL.md", "skills/swarm-review/SKILL.md", "skills/reviewdesk-respond/SKILL.md"]

const SCRIPT_CALL = /scripts\/reviewdesk\.(?:mjs|sh|ps1) (\S+)(.*)$/

const skillLines = SKILLS.flatMap((path) => read(path).split("\n"))

const skillCalls = skillLines.flatMap((line) => {
  const call = SCRIPT_CALL.exec(line)

  return call === null ? [] : [{ command: call[1] ?? "", rest: call[2] ?? "" }]
})

const optionsIn = (text: string): ReadonlyArray<string> => [...text.matchAll(/--([a-z][a-z-]*)/g)].map((match) => match[1] ?? "")

const describedOptions = skillLines
  .filter((line) => !/git|svn/i.test(line))
  .flatMap((line) => [...line.matchAll(/`(--[^`]*)`/g)].flatMap((span) => optionsIn(span[1] ?? "")))

const cliCommands: ReadonlyArray<string> = Object.keys(CLI_USE_CASES)

const isCliCommand = (command: string): command is keyof typeof CLI_USE_CASES => cliCommands.includes(command)

const skillCommands = skillCalls.flatMap(({ command }) => (isCliCommand(command) ? [command] : []))

const takesOption = (command: keyof typeof COMMANDS, option: string): boolean => COMMANDS[command].options.some((known) => known === option)

const refusedOptions = skillCalls.flatMap(({ command, rest }) =>
  isCliCommand(command) ? optionsIn(rest).flatMap((option) => (takesOption(command, option) ? [] : [`${command} --${option}`])) : []
)

const unknownSkillCommands = skillCalls.flatMap(({ command }) => (isCliCommand(command) ? [] : [command]))

const commandsForSkill = Object.entries(CLI_USE_CASES).flatMap(([command, id]) => (surfacesOf(id).includes("skill") ? [command] : []))

describe("スキルの書き出しスクリプトの使い方とユースケース", () => {
  it("スキルの例は、書き出しスクリプトにあるサブコマンドと、そのサブコマンドが受け取る引数だけを使う", () => {
    expect(skillCalls.length).toBeGreaterThan(0)
    expect(unknownSkillCommands).toStrictEqual([])
    expect(refusedOptions).toStrictEqual([])
    expect(describedOptions.filter((option) => !skillCommands.some((command) => takesOption(command, option)))).toStrictEqual([])
  })

  it("スキルの例は、スキルから使うユースケースのサブコマンドを全て示す", () => {
    expect([...new Set(skillCommands)].toSorted()).toStrictEqual(commandsForSkill.toSorted())
  })
})

const ACTION_STEPS = { Review: "review.run", "Post review comments": "review.post-pull-request" } as const satisfies Readonly<
  Record<string, UseCaseId>
>

const isActionStep = (name: string): name is keyof typeof ACTION_STEPS => Object.hasOwn(ACTION_STEPS, name)

const actionSteps = (): ReadonlyArray<{ readonly name: string; readonly body: string }> =>
  read("action.yml")
    .split(/^ {4}- /m)
    .slice(1)
    .flatMap((step) => {
      const name = /^name: (.+)$/m.exec(step)?.[1]

      return name === undefined ? [] : [{ name: name.trim(), body: step }]
    })

const IMPLEMENTED: Readonly<Record<Exclude<Surface, "web">, ReadonlyArray<UseCaseId>>> = {
  vscode: Object.values(COMMAND_USE_CASES),
  cli: Object.values(CLI_USE_CASES),
  skill: skillCommands.map((command) => CLI_USE_CASES[command]),
  "github-actions": actionSteps().flatMap(({ name }) => (isActionStep(name) ? [ACTION_STEPS[name]] : []))
}

const useCasesOf = (actor: Actor): ReadonlyArray<string> =>
  Object.entries(USE_CASES).flatMap(([id, { actors }]) => (actors.some((candidate) => candidate === actor) ? [id] : []))

describe("ユースケースと、それを実装する画面やツール", () => {
  it.each(ACTORS)("%sには、使えるユースケースがある", (actor) => {
    expect(useCasesOf(actor).length).toBeGreaterThan(0)
  })

  const useCaseIds = Object.keys(USE_CASES).filter((id): id is UseCaseId => Object.hasOwn(USE_CASES, id))

  it.each(SURFACES.filter((surface): surface is Exclude<Surface, "web"> => surface !== "web"))(
    "%sが実装するユースケースは、それを使うと決めたユースケースと過不足なく同じ",
    (surface) => {
      const declared = useCaseIds.filter((id) => surfacesOf(id).includes(surface))

      expect([...new Set(IMPLEMENTED[surface])].toSorted()).toStrictEqual(declared.toSorted())
    }
  )

  it("GitHub Actionsでは、スキルでレビューし、reviewdogで投稿する", () => {
    const bodies = new Map(actionSteps().map(({ name, body }) => [name, body]))

    expect(bodies.get("Review")).toContain("skills/swarm-review")
    expect(bodies.get("Review")).toContain("skills/reviewdesk-record")
    expect(bodies.get("Post review comments")).toContain("reviewdog ")
  })

  it.each(useCaseIds)("%sのアクターは、そのユースケースを実装する画面やツールを使える", (id) => {
    const { actors, surfaces } = USE_CASES[id]
    const reachable = new Set(surfaces.flatMap((surface) => SURFACE_ACTORS[surface]))

    expect(surfaces.length).toBeGreaterThan(0)
    expect(actors.filter((actor) => !reachable.has(actor))).toStrictEqual([])
    expect(
      surfaces.filter((surface) => !SURFACE_ACTORS[surface].some((actor) => actors.some((candidate) => candidate === actor)))
    ).toStrictEqual([])
  })
})
