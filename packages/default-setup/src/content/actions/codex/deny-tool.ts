/** CDX: Deny Tool — declines a pending approval request. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { getCodexState, killTurn, requestTurnInterrupt, updateChatState, persistCodexState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Deny Tool',
  description: 'Declines a pending Codex approval request.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId } = params as { threadId: string };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const pending = getCodexState(services, threadId)?.pendingApproval;
  if (!pending) return { success: false, reason: 'no pending approval' };

  // Mark approval block as responded. It has its answer, so stopping the turn has nothing of it to withdraw
  persistCodexState(services, threadId, { pendingApproval: undefined });
  services.chat.updateMessageState(pending.approvalMessageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: { approved: false, decision: 'decline' },
    asideText: `✗ Denied — ${pending.summary || 'tool request'}`,
  });

  // A plan waits for its approval with no turn. A tool's request is declined on the app server, and the turn stopped
  if (pending.method !== 'plan/approval') {
    try {
      services.codex.respondToApproval(pending.requestId, 'decline');
    } catch (error) {
      services.logger.warn('[codex] failed to send decline — app-server may have crashed', { error: (error as Error)?.message });
    }
    if (!requestTurnInterrupt(services, threadId)) killTurn(services, threadId);
  }

  updateChatState(services, threadId as EntityId, 'idle');
  return { success: true };
}
