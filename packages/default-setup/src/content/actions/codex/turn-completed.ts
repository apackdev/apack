/** CDX: Turn Completed — finalizes session stats and creates diff artifact. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '../../../replaced/services.ts';
import { getCodexState, persistCodexState, updateCodexState, updateChatState } from './_helpers/thread-context.ts';
import { createTurnDiff } from '../claude-code/_helpers/turn-diff.ts';
import type { AgentTurnChanges } from '#features/threads/be/types.ts';

export const meta: ActionMeta = {
  label: 'CDX: Turn Completed',
  description: 'Finalizes session stats and creates diff artifact after a Codex turn.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    usage: { type: 'object', description: 'What the thread has used since it began', required: false },
    tokensBefore: { type: 'number', description: 'What the thread had used before the turn', required: false },
    toolCallCount: { type: 'number', required: false },
    recentTools: { type: 'array', required: false },
    mutatedPaths: { type: 'array', required: false },
    hadErrors: { type: 'boolean', required: false },
    stopped: { type: 'boolean', description: 'Whether the user stopped the turn', required: false },
    turn: { type: 'object', description: 'What the turn changed, and the copies it can be taken back from', required: false },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, usage, tokensBefore, hadErrors, stopped, mutatedPaths, toolCallCount, recentTools, turn } = params as {
    threadId: string;
    usage?: { input: number; output: number; reasoning?: number };
    tokensBefore?: number;
    hadErrors?: boolean;
    stopped?: boolean;
    mutatedPaths?: string[];
    toolCallCount?: number;
    recentTools?: Array<{ name: string; summary?: string; at: number }>;
    turn?: AgentTurnChanges;
  };

  if (!threadId) return { success: false, reason: 'missing threadId' };

  // The turn may have changed files with no file event for each: the code surface reads the repository again
  services.emitter.tell('default-setup/code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });

  // What the thread had used when a turn of it was last counted. One begun elsewhere had none counted here, and what it
  // used there is no part of what this turn did for its goal
  const prevState = getCodexState(services, threadId);
  const counted = (prevState?.totalTokens?.input ?? 0) + (prevState?.totalTokens?.output ?? 0);
  const prevTotalSum = counted || (tokensBefore ?? 0);

  updateCodexState(services, threadId as EntityId, (prev) => ({
    turns: (prev.turns ?? 0) + 1,
    totalTokens: usage ?? prev.totalTokens,
    toolCallCount: (prev.toolCallCount ?? 0) + (toolCallCount ?? 0),
    recentTools:
      Array.isArray(recentTools) && recentTools.length > 0
        ? [
            ...(prev.recentTools ?? []),
            ...recentTools.map((tool) => ({
              name: tool.name,
              summary: tool.summary ?? '',
              at: tool.at,
            })),
          ].slice(-5)
        : prev.recentTools,
    lastTurnAt: Date.now(),
  }));

  // ─── Goal token accounting ────────────────────────────────────────
  const goal = prevState?.goal;
  if (goal && goal.status === 'active' && usage) {
    const currTotalSum = (usage.input ?? 0) + (usage.output ?? 0);
    const turnDelta = Math.max(0, currTotalSum - prevTotalSum);
    const newUsed = (goal.tokensUsed ?? 0) + turnDelta;

    const goalPatch: Partial<typeof goal> = { tokensUsed: newUsed };

    if (goal.tokenBudget && newUsed >= goal.tokenBudget) {
      goalPatch.status = 'budget_limited';
    }
    if (goal.objectiveEdited) {
      goalPatch.objectiveEdited = false;
    }

    persistCodexState(services, threadId as string, { goal: { ...goal, ...goalPatch } });
  }

  const cdxState = getCodexState(services, threadId);
  // The message that waited for this turn may have started the thread's next one, whose state this is not to write over
  const running = services.codex.hasTurn(threadId);
  if (!running && cdxState?.chatState !== 'error') {
    // A turn the user stopped didn't complete, so it is no success either
    updateChatState(services, threadId as EntityId, !hadErrors && !stopped ? 'success' : 'idle');
  }

  const artifactId = await createTurnDiff(services, { threadId: threadId as EntityId, turn, mutatedPaths, cwd: cdxState?.cwd });

  // Stopping a turn stops the loop toward the goal too, until the user says something more
  const shouldContinueGoal = !!(cdxState?.goal?.status === 'active' && !running && !hadErrors && !stopped);

  return { success: true, hadErrors: !!hadErrors, artifactId, shouldContinueGoal };
}
