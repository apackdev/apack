/**
 * CDX: Compact - starts Codex app-server compaction for the current thread.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import type { CommandParams } from '../_helpers/slash-command.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CDX: Compact',
  description: 'Compact the active Codex thread.',
  category: 'codex',
  input: {
    command: { type: 'string', required: true },
    text: { type: 'string', required: false },
    threadId: { type: 'string', required: false },
    references: { type: 'object', required: false },
  },
};

export async function action(params: CommandParams, services: Services) {
  const { threadId } = params;

  if (!threadId) {
    return { success: false, command: 'cdx-compact', text: 'No active thread.' };
  }

  try {
    const result = (await services.action.executeIfFound('CDX: Handle Summarize', { threadId })) as
      | { success?: boolean; error?: string; reason?: string }
      | undefined;
    if (!result?.success) {
      return {
        success: false,
        command: 'cdx-compact',
        text: result?.error || result?.reason || 'Compaction could not be started.',
      };
    }
    return { success: true, command: 'cdx-compact', text: 'Compaction started.' };
  } catch (error) {
    const text = `cdx-compact failed: ${messageOf(error)}`;
    services.chat.sendBlockMessage({ threadId, text, blocks: [] });
    return { success: false, command: 'cdx-compact', text };
  }
}
