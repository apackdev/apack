/** CDX: Answer Questions — gives a turn the answers to what it asked the user, and it goes on with them. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import type { BlockResponse } from '#features/threads/be/types.ts';
import { goOnWithTurn, requestOn, settleRequest, withdrawRequest } from './_helpers/thread-context.ts';
import { answersTo } from './_helpers/user-requests.ts';

export const meta: ActionMeta = {
  label: 'CDX: Answer Questions',
  description: 'Sends the answers to what Codex asked to its app server.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    response: { type: 'any', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId, response } = params as { threadId: string; messageId: string; response: BlockResponse };
  if (!threadId || !messageId) return { success: false, reason: 'missing threadId or messageId' };

  const pending = requestOn(services, threadId, messageId);
  if (pending?.kind !== 'questions') return { success: false, reason: 'no pending questions' };

  try {
    services.codex.answerQuestions(pending.requestId, answersTo(pending.questions, response));
  } catch (error) {
    services.logger.warn('[codex] failed to send answers — app-server may have crashed', { error: (error as Error)?.message });
    withdrawRequest(services, threadId, pending);
    return { success: false, reason: 'app-server unavailable' };
  }
  settleRequest(services, threadId, pending);
  goOnWithTurn(services, threadId);

  return { success: true };
}
