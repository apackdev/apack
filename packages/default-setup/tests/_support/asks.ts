// What an ask that a spec made ended with, as a value to assert on: its answer, or its refusal. Each throws naming the
// other outcome, so a case expecting an answer fails on the refusal's message and not on a field read from `undefined`
// several lines later.
import type { Outcome } from '@apackdev/state';

type Asked<T> = Promise<Outcome<T, { readonly kind: string; readonly message: string }>>;

/** Why an ask was refused: of what kind, in which words, and what its kind carries beside them */
export interface Refusal {
  kind: string;
  message: string;
  [detail: string]: unknown;
}

/**
 * What the ask was answered with; throws its refusal. Its type is the ask's own. The harness's `app.ask` has none to give:
 * a case names it, or reads the fields of an `any`
 */
export function answered<T>(asked: Asked<T>): Promise<unknown extends T ? any : T>;
export function answered<T>(asked: Asked<unknown>): Promise<T>;
export async function answered(asked: Asked<unknown>): Promise<unknown> {
  const outcome = await asked;
  if (!outcome.ok) throw new Error(`Refused (${outcome.failure.kind}): ${outcome.failure.message}`);
  return outcome.value;
}

/** Why the ask was refused; throws its answer */
export async function refused(asked: Asked<unknown>): Promise<Refusal> {
  const outcome = await asked;
  if (outcome.ok) throw new Error(`Answered, where a refusal was expected: ${JSON.stringify(outcome.value)}`);
  return outcome.failure;
}
