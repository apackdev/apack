/** CDX: Handle Rewind Unsupported — Codex rollback cannot restore local files. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { giveThreadBack } from './_helpers/queued-message.ts';
import { rollBackHistory, takeThread } from './_helpers/revert.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Rewind Unsupported',
  description: 'Performs Codex conversation rollback and explains that file rewind is unsupported.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    deletedTurnCount: { type: 'number', required: false },
  },
};

interface RewindParams {
  threadId: EntityId;
  messageId?: string;
  deletedTurnCount?: number;
}

export async function action(params: RewindParams, services: Services) {
  const { threadId, deletedTurnCount } = params;
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const claim = takeThread(services, threadId);
  try {
    const revert = await rollBackHistory(services, threadId, deletedTurnCount);

    services.chat.sendBlockMessage({
      threadId,
      text: 'Codex reverted the conversation, but file rewind is not available for Codex threads yet. Codex app-server rollback only changes conversation history and does not restore local file changes.',
      blocks: [],
      forkable: false,
    });

    return { success: true, revert };
  } finally {
    await giveThreadBack(services, claim);
  }
}
