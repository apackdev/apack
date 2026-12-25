import { onScopeDispose, shallowRef } from 'vue';
import { notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/**
 * What a part of a page tries that can be refused. It shows why itself, in `problem`, for as long as it is there: a
 * download can take longer than somebody stays, and then a notice says how it ended.
 */
export function useAttempts() {
  const problem = shallowRef<{ title: string; text: string }>();
  let isGone = false;
  onScopeDispose(() => {
    isGone = true;
  });

  /** Answers whether it was done. `done` is what to say of that to somebody who isn't there to see it */
  async function attempt(failed: string, change: () => Promise<unknown>, done?: string): Promise<boolean> {
    problem.value = undefined;
    try {
      await change();
      if (isGone && done) notify({ kind: 'success', title: done });
      return true;
    } catch (error) {
      const said = { title: failed, text: errorMessage(error) };
      if (isGone) notify({ kind: 'error', ...said });
      else problem.value = said;
      return false;
    }
  }
  return { problem, attempt };
}
