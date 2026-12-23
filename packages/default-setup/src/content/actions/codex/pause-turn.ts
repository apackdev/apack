/** CDX: Pause Turn — interrupts the running Codex turn on user pause. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { getCodexState, killTurn, requestTurnInterrupt, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Pause Turn',
  description: 'Interrupts the running Codex turn.',
  category: 'codex',
  input: { threadId: { type: 'string', required: true } },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId } = params as { threadId: string };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const prior = getCodexState(services, threadId);
  if (!services.codex.hasTurn(threadId) && !prior?.pendingRequests?.length) return { success: true, noop: true };

  // With no turn, what there is to stop is a plan waiting for its approval
  if (!requestTurnInterrupt(services, threadId)) killTurn(services, threadId);
  updateChatState(services, threadId as EntityId, 'idle');
  return { success: true };
}
