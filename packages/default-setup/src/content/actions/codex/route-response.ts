/** CDX: Route Response — says what an answer on the thread is to, for the flow's branch node. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { getCodexState, requestOn } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Route Response',
  description: 'Routes interactive block responses to the appropriate Codex handler.',
  category: 'codex',
  input: {
    messageId: { type: 'string', required: true },
    threadId: { type: 'string', required: true },
    response: { type: 'any', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { messageId, threadId, response } = params as { messageId: string; threadId: string; response?: BlockResponse };
  if (!threadId || !messageId) return { success: false, reason: 'missing threadId or messageId' };

  const state = getCodexState(services, threadId);
  if (!state) return { success: false, reason: 'no codex state' };
  const answer = { success: true, threadId, messageId, response };

  if (state.pendingDirectorySelect?.pickerMessageId === messageId) {
    return { ...answer, directorySelect: true, pendingDirectorySelect: state.pendingDirectorySelect };
  }

  // The thread asks other things too, and what one of them was answered is no answer to another
  const pending = requestOn(services, threadId, messageId);
  if (!pending) return { ...answer, noop: true };

  if (pending.kind === 'plan' && typeof response === 'string' && response.trim()) {
    return { ...answer, planFeedback: true, feedbackText: response.trim() };
  }
  if (pending.kind === 'questions') {
    const cancelled = typeof response !== 'string' && (!response || 'cancelled' in response);
    return { ...answer, ...(cancelled ? { denied: true } : { questions: true }) };
  }

  // Only what allows it does: a cancelled answer, or one with no decision in it, allows nothing
  const decision = typeof response === 'object' && 'decision' in response ? response.decision : undefined;
  const approval = decision === 'accept' || decision === 'acceptForSession';
  return { ...answer, ...(approval ? { approval, decision } : { denied: true }) };
}
