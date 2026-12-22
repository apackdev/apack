/** CDX: Handle Rewind Unsupported — Codex rollback cannot restore local files. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Rewind Unsupported',
  description: 'Performs Codex conversation rollback and explains that file rewind is unsupported.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    deletedUserMessageCount: { type: 'number', required: false },
  },
};

interface RewindParams {
  threadId: EntityId;
  messageId?: string;
  deletedUserMessageCount?: number;
}

export async function action(params: RewindParams, services: Services) {
  const { threadId, messageId, deletedUserMessageCount } = params;
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const revert = await services.action.executeIfFound('CDX: Handle Revert', {
    threadId,
    messageId,
    deletedUserMessageCount,
  });

  services.chat.sendBlockMessage({
    threadId,
    text: 'Codex reverted the conversation, but file rewind is not available for Codex threads yet. Codex app-server rollback only changes conversation history and does not restore local file changes.',
    blocks: [],
    forkable: false,
  });

  return { success: true, revert };
}
