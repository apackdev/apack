// Waiting in a test for something to have happened, with no guess at how long that takes. A deadline on the clock fails
// a healthy test on a busy machine, and what ends a wait for something that never happens is the progress guard around
// the test (`@apackdev/tools/testing`'s `vitest-progress-guard.ts`), once nothing happens at all.
//
// Published through `@apackdev/sdk/testing`. The entry of its own, which names source alone, is for this repository's
// specs, which take this without the rest.

/**
 * What this process waits for, each as a sentence: what the guard says of a test it ends. On `globalThis`, since the
 * guard and a test may each have loaded a copy of this module
 */
const WAITS = ((globalThis as { [key: symbol]: Set<() => string> | undefined })[Symbol.for('apack.waits')] ??= new Set());

/**
 * Asks `check` until it stops throwing, and answers what it returned: `vi.waitFor` with no clock of its own. For a wait
 * on another process, a file it writes, or this process's own state. It asks every `interval` milliseconds, and less
 * often the longer that has taken, since asking is work too and a wait that never ends would look like some.
 */
export function settles<T>(check: () => T | Promise<T>, { interval = 50 }: { interval?: number } = {}): Promise<T> {
  let tries = 0;
  let last: unknown;
  const waiting = () => `${(last instanceof Error ? last.message : String(last)).split('\n')[0]} (asked ${tries} times)`;
  return new Promise<T>((resolve) => {
    const attempt = async (): Promise<void> => {
      tries++;
      try {
        resolve(await check());
        WAITS.delete(waiting);
      } catch (error) {
        last = error;
        WAITS.add(waiting);
        // Its test may be over and this still asking, which is to keep nothing open
        setTimeout(() => void attempt(), interval * (1 + tries / 20)).unref();
      }
    };
    void attempt();
  });
}
