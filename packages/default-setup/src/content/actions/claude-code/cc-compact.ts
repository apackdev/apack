/**
 * CC: Compact — compacts a Claude Code session's context and creates a marker message.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '#generated/services.ts';
import { getClaudeState, persistClaudeState, updateChatState } from './_helpers/thread-context.ts';
import { giveThreadBack } from './_helpers/queued-message.ts';

export const meta: ActionMeta = {
  label: 'CC: Compact',
  description: 'Compact a Claude Code session context',
  category: 'claude-code',
  input: {
    command: { type: 'string', required: true },
    text: { type: 'string', required: false },
    threadId: { type: 'string', required: false },
    references: { type: 'object', required: false },
  },
};

export async function action(
  params: Record<string, any>,
  services: Services,
) {
  const { text, threadId } = params;
  const args = text?.trim() ? text.trim().split(/\s+/) : [];

  let result: { text: string; data?: any; skipMessage?: boolean };

  try {
    result = await handleCompact(args, services, threadId);
  } catch (error: any) {
    result = { text: `cc-compact failed: ${error?.message || 'Unknown error'}` };
  }

  if (threadId && !result.skipMessage) {
    services.chat.sendBlockMessage({ threadId, text: result.text, blocks: [] });
  }

  return { success: true, command: 'cc-compact', text: result.text };
}

async function handleCompact(
  args: string[],
  services: Services,
  threadId?: string,
): Promise<{ text: string; data?: any; skipMessage?: boolean }> {
  if (!threadId) return { text: 'No active thread — run a Claude Code turn first.' };

  const ccState = getClaudeState(services, threadId);
  const sessionId = ccState?.sessionId;
  if (!sessionId) return { text: 'No active session — run a Claude Code turn first.' };

  // Compacting is a turn of the thread's: a message sent meanwhile waits for it, and pausing ends it
  const { claimTurn, storeHandle, holdsTurn } = services.cli.claudeCode;
  const claim = claimTurn(threadId);
  if (!claim) return { text: 'A turn is already running — wait for it to finish before compacting.' };

  updateChatState(services, threadId as any, 'working');
  try {
    const sessionCwd = ccState?.cwd;
    const prompt = args.length > 0 ? `/compact ${args.join(' ')}` : '/compact';
    const handle = await services.cli.claudeCode.query({
      ...(sessionCwd && { cwd: sessionCwd }),
      prompt,
      resume: sessionId,
      permissionMode: 'plan',
    });

    if (!storeHandle(claim, handle)) return { text: 'Compaction stopped.' };
    const result = await handle.result;

    // The CLI forks the session during /compact — persist the new ID
    // so subsequent turns resume the compacted session, not the stale one.
    if (result.sessionId && result.sessionId !== sessionId) {
      persistClaudeState(services, threadId, { sessionId: result.sessionId });
    }

    const summaryText = result.text || 'Session compacted.';

    const { compactedMessageIds } = services.chat.createMarkerMessage({
      threadId: threadId as any,
      text: summaryText,
    });

    return { text: summaryText, skipMessage: compactedMessageIds.length > 0 };
  } catch (error) {
    // Its process was ended with the turn, which is not a compaction that failed
    if (!holdsTurn(claim)) return { text: 'Compaction stopped.' };
    throw error;
  } finally {
    if (holdsTurn(claim) && !await giveThreadBack(services, claim)) updateChatState(services, threadId as any, 'idle');
  }
}
