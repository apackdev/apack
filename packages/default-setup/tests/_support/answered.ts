import type { UntypedAskOutcome } from '@apackdev/sdk/events';
import type { Outcome } from '@apackdev/state';

/** What an ask was answered with; a refusal is thrown, saying of what kind it was and why */
export function answered<T>(outcome: UntypedAskOutcome): T {
  if (!outcome.ok) throw new Error(`Refused (${outcome.failure.kind}): ${outcome.failure.message}`);
  return outcome.value as T;
}

/** The same of an ask still under way, typed by what it asks */
export const answerOf = async <T>(asked: Promise<Outcome<T, { kind: string; message: string }>>): Promise<T> => answered(await asked);
