import { commentsOf } from "../shared/comments.ts"
import type { LocatedFinding } from "../shared/files.ts"
import { lineColumnAt } from "../shared/text.ts"

export const suppressionDirectives = (): readonly string[] => [
  ["oxlint", "disable"].join("-"),
  ["@ts", "expect", "error"].join("-"),
  ["@ts", "ignore"].join("-"),
  ["@ts", "nocheck"].join("-"),
  ["eslint", "disable"].join("-"),
  ["fallow", "ignore"].join("-"),
  ["oxfmt", "ignore"].join("-"),
  ["prettier", "ignore"].join("-"),
  ["@effect", "diagnostics"].join("-"),
  ["mutator", "disable"].join("-"),
  ["Stryker", "disable"].join(" ")
]

export const findSuppressions = (path: string, source: string): ReadonlyArray<LocatedFinding> =>
  commentsOf(path, source).flatMap(({ start, end }) =>
    suppressionDirectives()
      .filter((directive) => source.slice(start, end).includes(directive))
      .map((directive) => {
        const { line, column } = lineColumnAt(source, start)

        return { line, column, message: `suppression comment is forbidden: ${directive}` }
      })
  )
