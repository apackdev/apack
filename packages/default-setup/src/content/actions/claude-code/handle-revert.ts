/**
 * CC: Handle Revert — cleans up Claude Code state when a thread is reverted
 * and sets up CLI-level session truncation for the next turn.
 *
 * Triggered by the `thread.revert` brain event with `kind: 'revert'`.
 * Kills any active CLI process, clears turn-level state, and stores a
 * `revertTo` flag with the CLI UUID of the last assistant message before
 * the revert point. The next chat action uses this to pass
 * `--resume-session-at` + `--fork-session` so the CLI creates a truncated
 * forked session.
 *
 * Variant paths (file rewind via `--rewind-files`, or `/compact`
 * summarization) live in sibling actions, `CC: Handle Rewind` and
 * `CC: Handle Summarize`; the rewind shares the set-up in `_helpers/revert.ts`.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import { truncateSession, withThreadHeld } from './_helpers/revert.ts';

export const meta: ActionMeta = {
  label: 'CC: Handle Revert',
  description: 'Cleans up Claude Code state and sets up CLI session truncation on revert.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    messageId: { type: 'string', description: 'Message ID being reverted to', required: true },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, messageId } = params as {
    threadId: string;
    messageId: string;
  };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  // The flow's pause step (CC: Pause Turn) already ran before this action. Ending the turn again is a safety net that
  // cleans up plan drafts, approval blocks, queued messages and mid-turn flags if that step was skipped or incomplete.
  const hadActiveHandle = !!services.cli.claudeCode.getHandle(threadId);
  const cliUuid = await withThreadHeld(services, threadId, () => truncateSession(services, threadId, messageId));

  return { success: true, hadActiveHandle, cliUuid };
}
