import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { commentsOf } from "./lint/shared/comments.ts"
import { availableRuntimes } from "./runtimes-contract/drivers.ts"
import { repositoryPath } from "./skill-scripts.ts"

const PYTHON = repositoryPath("scripts/runtimes/reviewdesk.py")

const POWERSHELL = repositoryPath("scripts/runtimes/reviewdesk.ps1")

const LIST_NAMES = `
import ast, json, sys

with open(sys.argv[1], encoding="utf-8") as file:
    nodes = list(ast.walk(ast.parse(file.read())))
imports = [alias.name for node in nodes if isinstance(node, ast.Import) for alias in node.names]
sources = ["." * node.level + (node.module or "") for node in nodes if isinstance(node, ast.ImportFrom)]
members = [alias.name for node in nodes if isinstance(node, ast.ImportFrom) for alias in node.names]
names = [node.id for node in nodes if isinstance(node, ast.Name)] + [node.attr for node in nodes if isinstance(node, ast.Attribute)]
print(json.dumps({"modules": sorted({*imports, *sources}), "names": sorted({*names, *members})}))
`

const Names = Schema.fromJsonString(Schema.Struct({ modules: Schema.Array(Schema.String), names: Schema.Array(Schema.String) }))

const runtimes = await availableRuntimes()

const pythonCommand = runtimes.find(({ script }) => PYTHON.endsWith(script))?.command ?? ""

const python = Schema.decodeSync(Names)(execFileSync(pythonCommand, ["-c", LIST_NAMES, PYTHON], { encoding: "utf8" }))

const PYTHON_MODULES = [
  "ctypes",
  "decimal",
  "fcntl",
  "functools",
  "json",
  "math",
  "os",
  "re",
  "stat",
  "sys",
  "time",
  "typing",
  "urllib.parse"
]

const PYTHON_ESCAPES =
  /^(?:__import__|connect|eval|exec(?:[lv]p?e?)?|fork(?:pty)?|popen|posix_spawnp?|socket|spawn[lv]p?e?|startfile|system)$/u

const powershellSource = readFileSync(POWERSHELL, "utf8")

const powershell = commentsOf(POWERSHELL, powershellSource).reduceRight(
  (text, { start, end }) => text.slice(0, start) + text.slice(end),
  powershellSource
)

const COMMAND_NAMES = `
$text = [IO.File]::ReadAllText($env:REVIEWDESK_SCRIPT, [Text.Encoding]::UTF8)
$syntax = [Management.Automation.Language.Parser]::ParseInput($text, [ref]$null, [ref]$null)
$syntax.FindAll({ $args[0] -is [Management.Automation.Language.CommandAst] }, $true) | ForEach-Object { $_.CommandElements[0].Extent.Text }
`

const shells = runtimes.flatMap(({ command, script }) => (POWERSHELL.endsWith(script) ? [command] : []))

const commandsReadBy = (shell: string): ReadonlyArray<string> =>
  execFileSync(shell, ["-NoProfile", "-Command", COMMAND_NAMES], {
    encoding: "utf8",
    env: { ...process.env, REVIEWDESK_SCRIPT: POWERSHELL }
  })
    .trim()
    .split(/\r?\n/u)

const found = (pattern: RegExp): ReadonlyArray<string> => [...new Set(powershell.match(pattern))].toSorted()

const POWERSHELL_COMMANDS = [
  "Find-Node",
  "Get-Command",
  "Get-Item",
  "Get-Location",
  "Invoke-Node",
  "Invoke-Reviewdesk",
  "Join-NativeArgument",
  "Select-Object",
  "Write-Output"
]

const POWERSHELL_ESCAPES =
  /\bNet\.\w+|\bReflection\.\w+|^\s*using\b.*|(?<=^|[\s;({|=])&\s*\S+|\b(?:bitsadmin|certutil|curl|iex|irm|iwr|saps|ssh|wget)\b/gimu

const NO_NETWORK = "レビューするコードを利用者の環境の外へ出さないよう、書き出しスクリプトは通信せず、通信する他のプログラムも動かさない"

const ADD_COMMAND =
  "自分の関数か、通信しない標準のコマンドを足した時は、このテストのPOWERSHELL_COMMANDSにも足す。文字列の中の、同じ形の語も拾う"

describe("PythonとPowerShellの書き出しスクリプトは、外と通信しない", () => {
  it("reviewdesk.pyが読み込むのは、通信しない標準のモジュールだけ", () => {
    expect(python.modules, `${NO_NETWORK}。通信しない標準のモジュールを足した時は、このテストのPYTHON_MODULESにも足す`).toStrictEqual(
      PYTHON_MODULES
    )
  })

  it("reviewdesk.pyは、他のプログラムを動かす関数や、一覧に無いモジュールを読む関数を使わない", () => {
    expect(python.names).not.toStrictEqual([])
    expect(
      python.names.filter((name) => PYTHON_ESCAPES.test(name)),
      `${NO_NETWORK}。変数や自分の関数なら、別の名前にする`
    ).toStrictEqual([])
  })

  it("reviewdesk.ps1が使うコマンドは、自分の関数と、通信しない標準のコマンドだけ", () => {
    expect(found(/\b[A-Z][A-Za-z]+-[A-Z]\w+/gu), `${NO_NETWORK}。${ADD_COMMAND}`).toStrictEqual(POWERSHELL_COMMANDS)
    expect(found(POWERSHELL_ESCAPES), `${NO_NETWORK}。文字列の中の、同じ形の語も拾う`).toStrictEqual([])
  })

  it.runIf(shells.length > 0)("PowerShellが読み取ったreviewdesk.ps1のコマンドも、一覧にあるものだけ", { timeout: 60_000 }, () => {
    const commands = shells.flatMap((shell) => commandsReadBy(shell))

    expect(commands).toContain("Invoke-Reviewdesk")
    expect(
      commands.filter((command) => !POWERSHELL_COMMANDS.includes(command)),
      `${NO_NETWORK}。gitのように、名前を書くだけでも他のプログラムが動く。${ADD_COMMAND}`
    ).toStrictEqual([])
  })

  it("reviewdesk.ps1が起動するのは、見つけたnodeだけ", () => {
    expect(
      powershell.match(/\bGet-Command \S+|\bInvoke-Node [^(\s]\S*|\bProcess\]::Start\([^,)]*|\bProcessStartInfo\]::new\([^,)]*/gu),
      `${NO_NETWORK}。動かしてよいのは、同じフォルダのreviewdesk.mjsを動かすnodeだけ`
    ).toStrictEqual([
      "ProcessStartInfo]::new($Node",
      "Process]::Start($start",
      "Get-Command node",
      "Invoke-Node $command.Source",
      "Invoke-Node $node"
    ])
  })
})
