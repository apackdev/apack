import type { Outcome } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';

export type Asked<T> = Promise<Outcome<T, { message: string }>>;

/** Waits for how something ended, and says why to the person when it wasn't done */
export async function told<T>(asked: Asked<T>): Asked<T> {
  const outcome = await asked;
  if (!outcome.ok) notify({ kind: 'error', title: outcome.failure.message });
  return outcome;
}
