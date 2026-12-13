import { userInfo } from "node:os"
import type { Author } from "../../core/review-run.ts"

export const personAuthor = (): Author => ({ name: userInfo().username, kind: "person" })
