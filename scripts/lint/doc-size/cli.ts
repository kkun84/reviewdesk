import { statSync } from "node:fs"
import { relative, resolve, sep } from "node:path"
import { listFiles, report, runAsCli, type CliRun } from "../shared/files.ts"
import { POLICY } from "./limits.ts"
import { checkDocs, isDocument, type DocPolicy } from "./rule.ts"

const REPO_ROOT = resolve(import.meta.dirname, "../../..")

export const run = (root: string, policy: DocPolicy): CliRun =>
  report(
    "doc-size",
    checkDocs(
      policy,
      listFiles([root], root).flatMap((file) =>
        isDocument(file) ? [{ path: relative(root, file).split(sep).join("/"), bytes: statSync(file).size }] : []
      )
    ),
    "文書を増やさない。守らせることは型、lint、テストで止める。採用しなかった案と理由は、プルリクエストの説明に書く。文書に書くのは、型、lint、テストで止められない方針と、コードを読んでも分からない設計だけにし、その分、要らない文を消す。上限を上げたり、新しい文書を足したりして通さない。文書を減らすか消したら、scripts/lint/doc-size/limits.tsの上限も直す"
  )

if (import.meta.main) {
  runAsCli(() => run(REPO_ROOT, POLICY))
}
