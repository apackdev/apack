/**
 * CC: Update Permission Mode — persists the user's permission mode choice
 * to thread context and auto-approves any pending control request when
 * switching to bypass mode.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import {
  getClaudeState,
  persistClaudeState,
  updateChatState,
  type ClaudeCodeThreadState,
  type PermissionMode,
} from './_helpers/thread-context.ts';
import { DONT_BYPASS } from './_helpers/auto-approve.ts';

export const meta: ActionMeta = {
  label: 'CC: Update Permission Mode',
  description: 'Persists the permission mode toggle and auto-approves pending requests on bypass.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    mode: { type: 'string', description: 'Permission mode to set', required: true },
  },
};

export async function action(
  params: { threadId: EntityId; mode: PermissionMode },
  services: Services,
) {
  const { threadId, mode } = params;
  if (!threadId || !mode) return { success: false, reason: 'missing threadId or mode' };

  const prior = getClaudeState(services, threadId);
  if (!prior) return { success: false, reason: 'no claude state on thread' };

  const updates: ClaudeCodeThreadState = { permissionMode: mode };
  let resumed = false;

  // If switching to bypass and there's a paused control request, auto-approve it.
  if (mode === 'bypassPermissions') {
    const pending = prior.pendingControlRequest;
    if (pending?.requestId && !DONT_BYPASS.has(pending.toolName)) {
      const handle = services.cli.claudeCode.getHandle(threadId);
      if (handle) {
        handle.respond(pending.requestId, {
          behavior: 'allow',
          updatedInput: pending.originalInput ?? {},
        });
        services.chat.updateMessageState(pending.approvalMessageId as EntityId, {
          responseTimestamp: Date.now(),
          blockResponse: { approved: true },
        });
        updates.pendingControlRequest = undefined;
        resumed = true;
      }
    }
  }

  persistClaudeState(services, threadId, updates);

  // If bypass auto-approved a paused turn, transition chat state immediately.
  if (resumed) {
    updateChatState(services, threadId, 'working');
  }

  return { success: true };
}
