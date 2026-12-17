import { userInfo } from "node:os"
import type { AuthorInput } from "../../core/finding-response.ts"

export const personAuthor = (): AuthorInput & { readonly kind: "person" } => ({ name: userInfo().username, kind: "person" })
