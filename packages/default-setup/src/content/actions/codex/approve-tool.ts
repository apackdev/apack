/** CDX: Approve Tool — allows what a turn asked to do on the app server, or starts the turn that carries out its plan. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { goOnWithTurn, requestOn, settleRequest, updateChatState, withdrawRequest } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Approve Tool',
  description: 'Allows a tool Codex asked to run, or starts carrying out its plan.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    decision: { type: 'string', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId, decision } = params as {
    threadId: string;
    messageId: string;
    decision: 'accept' | 'acceptForSession';
  };
  if (!threadId || !messageId) return { success: false, reason: 'missing threadId or messageId' };

  const pending = requestOn(services, threadId, messageId);
  if (!pending || pending.kind === 'questions') return { success: false, reason: 'no pending approval' };
  const approved = { ended: '✓ Approved', blockResponse: { approved: true, decision } };

  // The planning turn is over, and the plan it ended with is in the thread for the next one
  if (pending.kind === 'plan') {
    settleRequest(services, threadId, pending, approved);
    updateChatState(services, threadId as EntityId, 'working');
    services.emitter.broadcast('default-setup/threads', { type: 'SET_PHASE', phase: 'default' });
    await services.action.executeIfFound('Codex Chat', {
      threadId,
      text: 'Approved. Implement the plan now.',
      mode: 'Codex',
      phase: 'default',
    });
    return { success: true, decision, planApproval: true };
  }

  try {
    services.codex.respondToApproval(pending.requestId, decision);
  } catch (err) {
    services.logger.warn('[codex] failed to send approval — app-server may have crashed', { error: (err as Error)?.message });
    withdrawRequest(services, threadId, pending);
    return { success: false, reason: 'app-server unavailable' };
  }
  settleRequest(services, threadId, pending, approved);
  goOnWithTurn(services, threadId);

  return { success: true, decision };
}
