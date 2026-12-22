/**
 * CDX: Reconcile State — clears stale codex run-state left over from a previous process.
 *
 * A thread's turn is this process's (`turn-slots.ts`), and runs in an app server
 * that is its child — after a restart no thread has one, and what a row says of
 * the turn it had is stale: an approval nothing is waiting for, a message that
 * would never be sent. A thread that has a turn is left alone: the flow also
 * starts again without a restart.
 *
 * Runs on flow entry before CDX: Start Server.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '#generated/services.ts';
import type { CodexThreadState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Reconcile State',
  description: 'Clears stale Codex run-state left over from a previous process.',
  category: 'codex',
  input: {},
};

export async function action(_params: Record<string, unknown>, services: Services) {
  const threads = services.repository.threadQueries.allUnfiltered();
  let fixed = 0;

  for (const thread of threads) {
    const cdx = thread.context?.codex as CodexThreadState | undefined;
    if (!cdx || services.codex.hasTurn(thread.id)) continue;

    const needsRepair =
      cdx.chatState === 'working' ||
      cdx.pendingApproval !== undefined ||
      cdx.queuedMessage !== undefined;

    if (!needsRepair) continue;

    const nextCdx = {
      ...cdx,
      chatState: 'idle',
      pendingApproval: undefined,
      queuedMessage: undefined,
    };

    const updates: Parameters<typeof services.repository.threadCommands.update>[1] = {
      context: { ...thread.context, codex: nextCdx },
    };

    if (thread.chatState === 'working') {
      updates.chatState = 'idle';
    }

    services.repository.threadCommands.update(thread.id, updates);
    fixed++;
  }

  if (fixed) {
    services.logger.info(`[codex] Reconciled stale state (threads=${fixed})`);
  }

  return { success: true, fixed };
}
