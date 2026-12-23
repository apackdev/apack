/** CDX: Handle Revert — roll back Codex app-server history after an app revert. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import { giveThreadBack } from './_helpers/queued-message.ts';
import { rollBackHistory, takeThread } from './_helpers/revert.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Revert',
  description: 'Rolls back Codex thread history after visible messages are reverted.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    deletedTurnCount: { type: 'number', required: false },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, deletedTurnCount } = params as {
    threadId: string;
    messageId?: string;
    deletedTurnCount?: number;
  };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const claim = takeThread(services, threadId);
  try {
    return await rollBackHistory(services, threadId, deletedTurnCount);
  } finally {
    await giveThreadBack(services, claim);
  }
}
