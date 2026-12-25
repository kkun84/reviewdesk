import { userInfo } from "node:os"
import { Option } from "effect"
import { isWrittenBy, type AuthorInput, type Reply } from "../../core/finding-response.ts"

export const personAuthor = (): AuthorInput & { readonly kind: "person" } => ({ name: userInfo().username, kind: "person" })

export const isMine = (reply: Reply): boolean => Option.exists(Option.liftThrowable(personAuthor)(), (me) => isWrittenBy(reply, me))
