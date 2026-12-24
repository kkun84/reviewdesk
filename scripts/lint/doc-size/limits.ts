import type { DocPolicy } from "./rule.ts"

export const POLICY: DocPolicy = {
  limits: new Map([
    ["AGENTS.md", 10931],
    ["docs/design.md", 123246],
    ["docs/lint-history.md", 27300],
    ["docs/review-run-format.md", 51932],
    ["scripts/lint/errors-as-values/README.md", 1098],
    ["scripts/lint/ja-space/README.md", 1529],
    ["scripts/lint/no-comments/README.md", 1812],
    ["scripts/lint/no-suppress/README.md", 1173],
    ["scripts/lint/pnpm-policy/README.md", 4196],
    ["scripts/lint/require-catch-binding/README.md", 1242]
  ]),
  unlimited: [/^README\.md$/u, /^CHANGELOG\.md$/u, /^examples\//u, /^skills\/[^/]+\/SKILL\.md$/u]
}
