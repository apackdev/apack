/** CDX: Refine Plan — starts another planning turn with what the user would have changed about the plan. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { requestOn, settleRequest, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Refine Plan',
  description: 'Starts a new plan turn with user feedback to refine the plan.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    feedbackText: { type: 'string', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId, feedbackText } = params as { threadId: string; messageId: string; feedbackText: string };
  if (!threadId || !messageId || !feedbackText?.trim()) {
    return { success: false, reason: 'missing threadId, messageId or feedbackText' };
  }

  const pending = requestOn(services, threadId, messageId);
  if (pending?.kind !== 'plan') return { success: false, reason: 'no pending plan' };
  settleRequest(services, threadId, pending);
  updateChatState(services, threadId as EntityId, 'working');

  // Start a new plan turn with feedback — stays in plan mode for refinement
  await services.action.executeIfFound('Codex Chat', {
    threadId,
    text: feedbackText,
    mode: 'Codex',
    phase: 'plan',
  });

  return { success: true };
}
