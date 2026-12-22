/**
 * CC: Stream Started — updates the session artifact with the CLI's session
 * details (sessionId, model, cwd) when the stream consumer receives the
 * first `system/init` event.
 *
 * Triggered by the `cc.stream.started` brain event emitted from the stream
 * consumer. This action is the single writer for session identity fields on
 * the artifact — the consumer only persists the sessionId to thread context
 * (critical for resume), while this action handles the UI-facing card.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { updateClaudeState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Stream Started',
  description: 'Updates the session artifact with CLI session details when streaming begins.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    sessionId: { type: 'string', description: 'CLI session ID', required: false },
    model: { type: 'string', description: 'Model used', required: false },
    cwd: { type: 'string', description: 'Working directory', required: false },
  },
};

export async function action(
  params: Record<string, unknown>,
  services: Services,
) {
  const { threadId, sessionId, model, cwd } = params as {
    threadId: string;
    sessionId?: string;
    model?: string;
    cwd?: string;
  };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  updateClaudeState(services, threadId as EntityId, (prev) => {
    const isNewSession = !!sessionId && sessionId !== prev.sessionId;
    return {
      sessionId: sessionId || '',
      model: model || '',
      cwd: cwd || '',
      // Reset context tracking when starting a fresh CLI session.
      ...(isNewSession ? { alertedThresholds: [], contextUsage: undefined } : {}),
    };
  });

  return { success: true, sessionId, model };
}
