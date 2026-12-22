/**
 * CC: Update Worktree — persists the user's worktree toggle to thread context.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '#generated/services.ts';
import { persistClaudeState, getClaudeState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Update Worktree',
  description: 'Persists the worktree toggle to thread context.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    useWorktree: { type: 'boolean', description: 'Whether to use a worktree', required: true },
  },
};

export async function action(
  params: { threadId: string; useWorktree: boolean },
  services: Services,
) {
  const { threadId, useWorktree } = params;
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const prior = getClaudeState(services, threadId);
  const wasWorktree = prior?.useWorktree ?? false;
  const isChanging = wasWorktree !== useWorktree;

  // If worktree mode is actually changing and a session exists, clear the
  // sessionId — the CLI can't resume a session across CWD changes because
  // --worktree shifts the project bucket the session JSONL is looked up from.
  persistClaudeState(services, threadId, {
    useWorktree,
    ...(isChanging && prior?.sessionId && { sessionId: undefined }),
  });

  return { success: true };
}
