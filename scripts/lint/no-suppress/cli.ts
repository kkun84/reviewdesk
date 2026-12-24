import { resolve } from "node:path"
import { hasCommentSyntax } from "../shared/comments.ts"
import { lintFiles, runAsCli, type CliRun } from "../shared/files.ts"
import { findSuppressions } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")

export const run = (args: ReadonlyArray<string>): CliRun =>
  lintFiles(
    "no-suppress",
    args,
    REPO_ROOT,
    hasCommentSyntax,
    findSuppressions,
    "警告は抑止コメントで黙らせず、コードを直す。規則に掛かる名前を、角括弧のアクセスなど別の書き方で避けない。警告が誤りだと考えるなら、設定を直し、その理由を設定のすぐ隣にコメントで書く。ミューテーションテストから外すファイルは、mutator.config.jsonのexcludeに書く"
  )

if (import.meta.main) {
  runAsCli(run)
}
