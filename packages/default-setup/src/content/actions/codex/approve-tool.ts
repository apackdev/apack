/** CDX: Approve Tool — sends an approval decision back to the app-server, or starts an execute turn after plan approval. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import type { ApprovalDecision } from '#features/code/be/services/codex/types.ts';
import type { ApprovalResponse } from './_helpers/approval-requests.ts';
import { persistCodexState, getCodexState, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Approve Tool',
  description: 'Sends approval decision to the Codex app-server for a pending tool request.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    requestId: { type: 'number', required: true },
    decision: { type: 'string', required: false },
    response: { type: 'any', required: false },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, response, ...given } = params as {
    threadId: string; requestId?: number; decision?: ApprovalDecision; response?: ApprovalResponse;
  };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  const state = getCodexState(services, threadId);
  const pending = state?.pendingApproval;
  if (!pending) return { success: false, reason: 'no pending approval' };

  // Extract decision from response flags or params
  const decision = given.decision || response?.decision || response?.flags?.decision || 'accept';

  // Mark approval block as responded
  const asideText = `✓ Approved — ${pending.summary || 'tool request'}`;
  services.chat.updateMessageState(pending.approvalMessageId as EntityId, {
    responseTimestamp: Date.now(),
    blockResponse: { approved: true, decision },
    asideText,
  });

  // Plan approval — start a new execute turn instead of responding to app-server
  if (pending.method === 'plan/approval') {
    persistCodexState(services, threadId, { pendingApproval: undefined });

    if (decision === 'accept' || decision === 'acceptForSession') {
      // Start a new turn in execute mode — the plan context is already in the thread
      updateChatState(services, threadId as EntityId, 'working');
      services.emitter.broadcast('default-setup/threads', { type: 'SET_PHASE', phase: 'default' });
      await services.action.executeIfFound('Codex Chat', {
        threadId,
        text: 'Approved. Implement the plan now.',
        mode: 'Codex',
        phase: 'default',
      });
    } else {
      updateChatState(services, threadId as EntityId, 'idle');
    }
    return { success: true, decision, planApproval: true };
  }

  // Tool approval — respond to the app-server's approval request
  try {
    services.codex.respondToApproval(pending.requestId, decision);
  } catch (err) {
    services.logger.warn('[codex] failed to send approval — app-server may have crashed', { error: (err as Error)?.message });
    return { success: false, reason: 'app-server unavailable' };
  }

  // Clear pending state and resume running
  persistCodexState(services, threadId, { pendingApproval: undefined });
  updateChatState(services, threadId as EntityId, 'working');

  return { success: true, decision };
}
