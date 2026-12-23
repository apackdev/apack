/** CDX: Deny Tool — refuses what a turn asked the user, which stops the turn. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { killTurn, requestOn, requestTurnInterrupt, settleRequest, updateChatState, withdrawRequest } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Deny Tool',
  description: 'Declines what Codex asked to do, or its questions, and stops its turn.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId } = params as { threadId: string; messageId: string };
  if (!threadId || !messageId) return { success: false, reason: 'missing threadId or messageId' };

  const pending = requestOn(services, threadId, messageId);
  if (!pending) return { success: false, reason: 'nothing pending' };

  // Settled first: it has its answer, so stopping the turn has nothing of it to withdraw. Questions have none, and are
  // dropped with the turn, as they are in Codex's own client
  if (pending.kind === 'questions') withdrawRequest(services, threadId, pending);
  else settleRequest(services, threadId, pending, { ended: '✗ Denied', blockResponse: { approved: false, decision: 'decline' } });

  if (pending.kind === 'approval') {
    try {
      services.codex.respondToApproval(pending.requestId, 'decline');
    } catch (error) {
      services.logger.warn('[codex] failed to send decline — app-server may have crashed', { error: (error as Error)?.message });
    }
  }
  // A plan waits for its approval with no turn
  if (pending.kind !== 'plan' && !requestTurnInterrupt(services, threadId)) killTurn(services, threadId);

  updateChatState(services, threadId as EntityId, 'idle');
  return { success: true };
}
