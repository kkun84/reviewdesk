import type { DocPolicy } from "./rule.ts"

export const POLICY: DocPolicy = {
  limits: new Map([
    ["AGENTS.md", 5060],
    ["docs/design.md", 119218],
    ["docs/review-run-format.md", 51932]
  ]),
  unlimited: [/^README\.md$/u, /^CHANGELOG\.md$/u, /^examples\//u, /^skills\/[^/]+\/SKILL\.md$/u]
}
