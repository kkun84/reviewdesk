import { relative, resolve, sep } from "node:path"
import { isScriptFile } from "../shared/comments.ts"
import { lintFiles, runAsCli, type CliRun } from "../shared/files.ts"
import { findComments } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")
const REVIEW_EXAMPLES = "examples" + sep

export const isHandWrittenScript = (file: string): boolean => isScriptFile(file) && !relative(REPO_ROOT, file).startsWith(REVIEW_EXAMPLES)

export const run = (args: ReadonlyArray<string>): CliRun =>
  lintFiles(
    "no-comments",
    args,
    REPO_ROOT,
    isHandWrittenScript,
    findComments,
    "TypeScriptとJavaScriptにはコメントを書かない(JSDocとテストも含む)。コメントで補いたくなった情報は、名前、型、関数とモジュールの分け方、テストで表す"
  )

if (import.meta.main) {
  runAsCli(run)
}
