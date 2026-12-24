import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { Schema } from "effect"
import { describe, expect, it } from "vitest"
import { availableRuntimes } from "./runtimes-contract/drivers.ts"
import { repositoryPath } from "./skill-scripts.ts"

const PYTHON = repositoryPath("scripts/runtimes/reviewdesk.py")

const POWERSHELL = repositoryPath("scripts/runtimes/reviewdesk.ps1")

const PYTHON_NAMES = `
import ast, json, sys

with open(sys.argv[1], encoding="utf-8") as file:
    nodes = list(ast.walk(ast.parse(file.read())))
modules = [alias.name for node in nodes if isinstance(node, ast.Import) for alias in node.names]
sources = ["." * node.level + (node.module or "") for node in nodes if isinstance(node, ast.ImportFrom)]
members = [node.attr for node in nodes if isinstance(node, ast.Attribute) and isinstance(node.value, ast.Name) and node.value.id == "os"]
named = [alias.name for node in nodes if isinstance(node, ast.ImportFrom) and node.module == "os" for alias in node.names]
print(json.dumps({"modules": sorted({*modules, *sources}), "osMembers": sorted({*members, *named})}))
`

const PythonNames = Schema.fromJsonString(Schema.Struct({ modules: Schema.Array(Schema.String), osMembers: Schema.Array(Schema.String) }))

const runtimes = await availableRuntimes()

const pythonCommand = runtimes.find(({ script }) => PYTHON.endsWith(script))?.command ?? ""

const python = Schema.decodeSync(PythonNames)(execFileSync(pythonCommand, ["-c", PYTHON_NAMES, PYTHON], { encoding: "utf8" }))

const powershell = readFileSync(POWERSHELL, "utf8")
  .replaceAll(/@'\r?\n[\s\S]*?\r?\n'@/gu, "''")
  .replaceAll(/^\s*#.*$/gmu, "")
  .replaceAll(/'(?:[^']|'')*'/gu, "''")
  .replaceAll(/"(?:[^"`]|`.|"")*"/gsu, '""')

const POWERSHELL_KEYWORD =
  /^(?:begin|break|catch|class|continue|do|else|elseif|end|enum|exit|finally|for|foreach|function|hidden|if|in|param|process|return|static|switch|throw|trap|try|until|using|while)$/iu

const POWERSHELL_COMMAND =
  /(?:^|[=|({;])[ \t]*(?:(?:return|throw)[ \t]+)?([A-Za-z_][\w.\\/-]*)(?=[ \t]+[\w$"'@(.\\/-]|[ \t]*(?:$|[|;)]))/gmu

const powershellCommands = new Set(
  Array.from(powershell.matchAll(POWERSHELL_COMMAND), ([, word = ""]) => word).filter((word) => !POWERSHELL_KEYWORD.test(word))
)

const POWERSHELL_FUNCTIONS = ["Find-Node", "Invoke-Node", "Invoke-Reviewdesk", "Join-NativeArgument"]

const POWERSHELL_CMDLETS = ["Get-Command", "Get-Item", "Get-Location", "Select-Object", "Write-Output"]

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

const STARTS_PROGRAM = /^(?:exec|fork|popen|posix_spawn|spawn|startfile|system)/u

const POWERSHELL_NETWORK = /\b(?:System\.)?Net\.\w+/giu

const POWERSHELL_PROGRAMS = /\b(?:Get-Command \S+|Process\]::Start\S*|ProcessStartInfo\S*)|(?<!\S)& ?\S+/giu

const matchesIn = (text: string, pattern: RegExp): ReadonlyArray<string> => [...text.matchAll(pattern)].map(([found]) => found)

describe("PythonとPowerShellの書き出しスクリプトは、外と通信せず、他のプログラムを動かさない", () => {
  it("reviewdesk.pyが読み込むモジュールは、確かめた物だけである", () => {
    expect(
      python.modules,
      "レビューするコードを利用者の環境の外へ出さないよう、通信するモジュールや、他のプログラムを動かすモジュールは使いません。どちらもしない標準ライブラリを足した時だけ、このテストの一覧にも足します"
    ).toStrictEqual(PYTHON_MODULES)
  })

  it("reviewdesk.pyは、osの関数で他のプログラムを動かさない", () => {
    expect(python.osMembers).toContain("path")
    expect(
      python.osMembers.filter((name) => STARTS_PROGRAM.test(name)),
      "他のプログラムを通して、レビューするコードが外へ出ることを防ぎます。差分はエージェントが作って渡すので、GitやSVNを動かす必要はありません"
    ).toStrictEqual([])
  })

  it("reviewdesk.ps1が呼ぶコマンドは、自分の関数と、確かめたコマンドだけである", () => {
    expect(
      [...powershellCommands].toSorted(),
      "gitやcurl.exeのように、名前を書くだけで他のプログラムが動きます。通信せず、他のプログラムも動かさないコマンドを足した時だけ、このテストの一覧にも足します"
    ).toStrictEqual([...POWERSHELL_FUNCTIONS, ...POWERSHELL_CMDLETS].toSorted())
  })

  it("reviewdesk.ps1は、通信する型を使わない", () => {
    expect(
      matchesIn(powershell, POWERSHELL_NETWORK),
      "レビューするコードを利用者の環境の外へ出さないよう、書き出しスクリプトは通信しません"
    ).toStrictEqual([])
  })

  it("reviewdesk.ps1が動かす他のプログラムは、nodeだけである", () => {
    expect(
      matchesIn(powershell, POWERSHELL_PROGRAMS),
      "動かしてよいのは、同じフォルダのreviewdesk.mjsを動かすnodeだけです。他のプログラムを通して、レビューするコードが外へ出ることを防ぎます"
    ).toStrictEqual(["ProcessStartInfo]::new($Node,", "Process]::Start($start)", "Get-Command node"])
  })
})
