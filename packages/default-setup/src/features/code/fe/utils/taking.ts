// The writes that take a text a person wrote: a commit its message, GitHub a comment. That text is kept until it is taken,
// but the state that asks ends with the folder or the pull request looked at, and a state that ended hears no answer. So
// each is asked for as a state's own work: it goes on whatever is looked at by then, and lets go of its text where it ends.
import type { Outcome, WorkFailure } from '@apackdev/state';

/** How `write` ended, once `letGo` was called where it was made */
export async function taking<Ended extends { readonly ok: boolean }>(write: Promise<Ended>, letGo: () => void): Promise<Ended> {
  const outcome = await write;
  if (outcome.ok) letGo();
  return outcome;
}

/** How a write that was a state's own work ended, as an ask of the state's says it */
export const endOf = <Value, Failure>(work: Outcome<Outcome<Value, Failure>, WorkFailure>): Outcome<Value, Failure | WorkFailure> =>
  work.ok ? work.value : work;
