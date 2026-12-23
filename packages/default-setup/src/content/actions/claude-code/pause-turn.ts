/**
 * CC: Pause Turn — stops the turn, and its CLI subprocess once it has one, when
 * the user clicks the Pause button.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { getClaudeState, stopTurn, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Pause Turn',
  description: 'Kills the CLI subprocess and ends the turn on user pause.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId } = params as { threadId: string };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  // No-op if nothing is running.
  const prior = getClaudeState(services, threadId);
  if (!services.cli.claudeCode.hasTurn(threadId) && !prior?.pendingControlRequest) {
    return { success: true, noop: true };
  }

  stopTurn(services, threadId);
  updateChatState(services, threadId as EntityId, 'idle');

  return { success: true };
}
