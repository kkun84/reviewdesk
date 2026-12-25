import { Effect, Result } from "effect"
import { InvalidFindings } from "./errors.ts"
import { loadFindings, type FindingsInput } from "./run-findings.ts"
import { takeSnapshots } from "./run-snapshots.ts"
import { resolveSubject, type SubjectInput } from "./run-subject.ts"
import { both, type Checked } from "./run-text.ts"

export const orInvalid = <A>(checked: Checked<A>): Effect.Effect<A, InvalidFindings> =>
  Result.isSuccess(checked) ? Effect.succeed(checked.success) : Effect.fail(new InvalidFindings({ errors: checked.failure }))

export const prepareRun = Effect.fn("prepareRun")(function* (subjectInput: SubjectInput, findingsInput: FindingsInput) {
  const [resolved, loaded] = yield* orInvalid(
    both(yield* resolveSubject(subjectInput), yield* loadFindings(findingsInput, subjectInput.kind))
  )

  const { criteria, findings } = loaded
  const subject = yield* orInvalid(yield* takeSnapshots(resolved, findings))

  return { subject, ...(criteria === undefined ? {} : { criteria }) }
})
