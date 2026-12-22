/**
 * CC: Turn Completed — finalizes the session artifact and creates the diff
 * artifact after a streaming turn ends.
 *
 * Triggered by the `cc.stream.completed` brain event emitted from the
 * stream consumer (both success and error paths). The consumer handles
 * ordering-critical state (writer finalize, toolActivity finalise, what the
 * turn changed, giving the thread back) before emitting the event.
 * This action handles the async-safe work: UI updates and artifact creation.
 * Queue drain stays in the consumer (ordering-critical).
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { getClaudeState, updateClaudeState, updateChatState, endGoal } from './_helpers/thread-context.ts';
import { createTurnDiff } from './_helpers/turn-diff.ts';
import type { AgentTurnChanges } from '#features/threads/be/types.ts';

export const meta: ActionMeta = {
  label: 'CC: Turn Completed',
  description: 'Finalizes session stats and creates diff artifact after a turn.',
  category: 'claude-code',
  input: {
    threadId: { type: 'string', description: 'Thread ID', required: true },
    sessionId: { type: 'string', description: 'CLI session ID', required: false },
    costUsd: { type: 'number', description: 'Total cost in USD', required: false },
    durationMs: { type: 'number', description: 'Turn duration in ms', required: false },
    toolCallCount: { type: 'number', description: 'Number of tool calls', required: false },
    mutatedFileCount: { type: 'number', description: 'Files mutated', required: false },
    mutatedPaths: { type: 'array', description: 'File paths that were mutated', required: false },
    hadErrors: { type: 'boolean', description: 'Whether errors occurred', required: false },
    stopped: { type: 'boolean', description: 'Whether the user stopped the turn', required: false },
    error: { type: 'string', description: 'Error message if failed', required: false },
    userText: { type: 'string', description: 'Original user message', required: false },
    contextUsage: { type: 'object', description: 'How full the context window is, when the event says', required: false },
    turn: { type: 'object', description: 'What the turn changed, and the copies it can be taken back from', required: false },
  },
};

export async function action(
  params: Record<string, any>,
  services: Services,
) {
  const {
    threadId,
    costUsd,
    durationMs,
    hadErrors,
    stopped,
    error: errorMsg,
    mutatedPaths,
    turn,
  } = params as {
    threadId: string;
    sessionId?: string;
    costUsd?: number;
    durationMs?: number;
    toolCallCount?: number;
    mutatedFileCount?: number;
    mutatedPaths?: string[];
    hadErrors?: boolean;
    stopped?: boolean;
    error?: string;
    userText?: string;
    turn?: AgentTurnChanges;
  };

  const log = services.logger;

  if (!threadId) return { success: false, reason: 'missing threadId' };

  // The turn may have changed files with no file event for each: the code surface reads the repository again
  services.emitter.tell('default-setup/code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });

  // ─── Update session artifact ──────────────────────────────────────
  const { toolCallCount } = params as { toolCallCount?: number };

  updateClaudeState(services, threadId as EntityId, (prev) => ({
    turns: (prev.turns ?? 0) + 1,
    totalCostUsd: (prev.totalCostUsd ?? 0) + (costUsd ?? 0),
    toolCallCount: (prev.toolCallCount ?? 0) + (toolCallCount ?? 0),
    lastTurnAt: Date.now(),
  }));

  // The message that waited for this turn is sent BEFORE this action fires
  // (stream-consumer awaits `replayQueuedMessage` before emitting
  // cc.stream.completed), so the thread may have its next turn already, with
  // chatState='working'. An unconditional 'idle' write here would overwrite
  // that and leave the chat panel looking stuck in idle for the entire
  // replayed turn — until a permission prompt or its own turn-completed
  // fires. When the thread has a turn, skip the idle transition AND the
  // success flash; that turn's own turn-completed will handle both.
  const ccState = getClaudeState(services, threadId);
  const running = services.cli.claudeCode.hasTurn(threadId);

  // The next turn of a goal starts below, and this one's changes are kept all the same
  const diffArtifact = createTurnDiff(services, { threadId: threadId as EntityId, turn, mutatedPaths, cwd: ccState?.cwd });

  // ─── Goal loop (checked before chatState transition to avoid success flash) ──
  // Stopping a turn stops the loop too, until the user says something more
  const goalState = ccState?.goal;
  if (goalState?.status === 'active' && !running && !stopped) {
    const MAX_GOAL_ITERATIONS = 20;

    // Check if model signaled goal met in the most recent assistant message
    const threadData = services.repository.chatQueries.threadData(threadId as any);
    const messages = threadData?.messages ?? [];
    const lastAssistant = messages.findLast(
      (m: any) => m.sender !== 'user' && m.text && !m.compacted,
    );
    const goalMet = lastAssistant?.text ? /\bGOAL_MET\b/.test(lastAssistant.text) : false;

    if (goalMet) {
      endGoal(services, threadId, 'met');
      services.chat.sendBlockMessage({
        threadId: threadId as any,
        text: `Goal achieved: ${goalState.condition}`,
        blocks: [],
      });
      // Fall through to chatState transition below
    } else if (goalState.iterations + 1 >= MAX_GOAL_ITERATIONS) {
      endGoal(services, threadId, 'failed');
      services.chat.sendBlockMessage({
        threadId: threadId as any,
        text: `Goal failed after ${MAX_GOAL_ITERATIONS} iterations: ${goalState.condition}`,
        blocks: [],
      });
      // Fall through to chatState transition below
    } else {
      // Increment iteration and auto-continue — skip chatState transition
      updateClaudeState(services, threadId as EntityId, {
        goal: { ...goalState, iterations: goalState.iterations + 1 },
      });
      updateChatState(services, threadId as EntityId, 'working');

      const iteration = goalState.iterations + 1;
      const prompt = [
        `Continue working toward the goal: "${goalState.condition}" (iteration ${iteration}/${MAX_GOAL_ITERATIONS}).`,
        'If the goal is fully met, say "GOAL_MET" in your response. Otherwise, keep working.',
      ].join('\n');

      try {
        await services.action.executeIfFound('Claude Code Chat', {
          threadId,
          text: prompt,
        });
      } catch (goalErr: any) {
        log.warn('goal continuation failed', { message: goalErr?.message });
        endGoal(services, threadId, 'failed');
        services.chat.sendBlockMessage({
          threadId: threadId as any,
          text: `Goal loop error: ${goalErr?.message || 'Unknown error'}`,
          blocks: [],
        });
      }

      return { success: true, goalContinuation: true, artifactId: await diffArtifact };
    }
  }

  if (!running) {
    // Don't overwrite a persistent 'error' state (e.g. session-not-found) —
    // markSessionBroken already set it and the user needs to see it.
    const currentChatState = ccState?.chatState;
    if (currentChatState !== 'error') {
      // A turn the user stopped didn't complete, so it is no success either
      const nextState = !hadErrors && !stopped ? 'success' : 'idle';
      log.debug('turn-completed chatState decision', {
        threadId, hadErrors, currentChatState, stopped, nextState,
      });
      updateChatState(services, threadId as EntityId, nextState);
      if (nextState === 'success') {
        services.emitter.broadcast('default-setup/threads', {
          type: 'FLASH_CHAT_STATE', threadId, stateId: 'success', durationMs: 3000,
        });
      }
    }
  }

  return {
    success: true,
    hadErrors: !!hadErrors,
    error: errorMsg,
    costUsd,
    durationMs,
    artifactId: await diffArtifact,
  };
}
