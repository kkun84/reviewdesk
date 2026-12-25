import { AUTHOR_KINDS } from "./finding-response.ts"

export const ACTORS = AUTHOR_KINDS

export type Actor = (typeof ACTORS)[number]

export const SURFACES = ["vscode", "web", "cli", "skill", "github-actions"] as const

export type Surface = (typeof SURFACES)[number]

export const SURFACE_ACTORS = {
  vscode: ["person"],
  web: ["person"],
  cli: ["agent"],
  skill: ["agent"],
  "github-actions": ["agent"]
} as const satisfies Readonly<Record<Surface, ReadonlyArray<Actor>>>

interface UseCase {
  readonly actors: ReadonlyArray<Actor>
  readonly surfaces: ReadonlyArray<Surface>
}

export const USE_CASES = {
  "review.run": { actors: ["agent"], surfaces: ["skill", "cli", "github-actions"] },
  "review.post-pull-request": { actors: ["agent"], surfaces: ["github-actions"] },
  "findings.list": { actors: ["agent"], surfaces: ["skill", "cli"] },
  "findings.export-table": { actors: ["person"], surfaces: ["web"] },
  "finding.respond": { actors: ["person", "agent"], surfaces: ["vscode", "web", "cli", "skill"] },
  "finding.edit-reply": { actors: ["person"], surfaces: ["vscode"] },
  "finding.view-history": { actors: ["person"], surfaces: ["vscode", "web"] },
  "finding.navigate": { actors: ["person"], surfaces: ["vscode"] },
  "run.open": { actors: ["person"], surfaces: ["vscode", "web"] },
  "run.share": { actors: ["person"], surfaces: ["vscode", "web"] },
  "run.import-replies": { actors: ["person"], surfaces: ["vscode", "web"] },
  "run.reveal": { actors: ["person"], surfaces: ["vscode"] },
  "run.delete": { actors: ["person"], surfaces: ["vscode"] },
  "snapshot.open": { actors: ["person"], surfaces: ["vscode", "web"] },
  "criterion.open": { actors: ["person"], surfaces: ["vscode"] },
  "workspace-file.open": { actors: ["person"], surfaces: ["vscode"] },
  "fix.apply": { actors: ["person"], surfaces: ["vscode", "web"] },
  "settings.open": { actors: ["person"], surfaces: ["vscode"] }
} as const satisfies Readonly<Record<string, UseCase>>

export type UseCaseId = keyof typeof USE_CASES
