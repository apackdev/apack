/** CDX: Stream Paused — updates chat state when a turn asks the user something. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { getCodexState, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Stream Paused',
  description: 'Updates chat state to paused when Codex asks the user something.',
  category: 'codex',
  input: { threadId: { type: 'string', required: true } },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId } = params as { threadId: string };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  // It may have its answer, or have been stopped, by the time the flow gets here
  if (!getCodexState(services, threadId)?.pendingRequests?.length) return { success: true, noop: true };
  updateChatState(services, threadId as EntityId, 'paused');
  return { success: true };
}
