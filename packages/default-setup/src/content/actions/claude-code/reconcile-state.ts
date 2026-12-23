/**
 * CC: Reconcile State — clears stale Claude Code run-state left over from a previous process.
 *
 * A thread's turn is this process's (`turn-slots.ts`), so after the BE restarts
 * none has one, and what a row says of the turn it had is stale: a message
 * waiting for it would never be sent, and the FE, which initialises chatStates
 * from the thread entity, would show the chat "working" indefinitely. A thread
 * that has a turn is left alone: the flow also starts again without a restart.
 *
 * Runs on flow entry before keepAlive.
 */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services } from '../../../replaced/services.ts';
import type { ClaudeCodeThreadState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CC: Reconcile State',
  description: 'Clears stale Claude Code run-state left over from a previous process.',
  category: 'claude-code',
  input: {},
};

export async function action(_params: Record<string, unknown>, services: Services) {
  const threads = services.repository.threadQueries.allUnfiltered();
  let threadsFixed = 0;
  let artifactsFixed = 0;

  for (const thread of threads) {
    if (services.cli.claudeCode.hasTurn(thread.id)) continue;
    const cc = thread.context?.claudeCode as ClaudeCodeThreadState | undefined;
    const isPaused = thread.chatState === 'paused';

    const needsContextRepair =
      cc
      && (cc.autoAcceptEdits !== undefined
        || cc.queuedMessage !== undefined
        || cc.turnStage !== undefined
        || (!isPaused && cc.pendingControlRequest !== undefined));
    const staleChatState = thread.chatState === 'working';

    if (!needsContextRepair && !staleChatState) continue;

    const updates: Parameters<typeof services.repository.threadCommands.update>[1] = {};

    if (needsContextRepair) {
      const nextCc = {
        ...cc,
        autoAcceptEdits: undefined,
        queuedMessage: undefined,
        turnStage: undefined,
        ...(!isPaused && { pendingControlRequest: undefined }),
      };
      updates.context = { ...thread.context, claudeCode: nextCc };
    }

    if (staleChatState) {
      updates.chatState = 'idle';
    }

    if (needsContextRepair) {
      // Also fix stale claude-session artifact chatState on this thread
      const artifact = services.repository.chatCommands.findArtifactByType(thread.id, 'claude-session');
      if (artifact) {
        const content = artifact.content as { chatState?: string } | undefined;
        if (content?.chatState === 'working') {
          services.repository.chatCommands.updateArtifact(artifact.id, { content: { ...content, chatState: 'idle' } });
          artifactsFixed++;
        }
      }
    }

    services.repository.threadCommands.update(thread.id, updates);
    threadsFixed++;
  }

  if (threadsFixed || artifactsFixed) {
    services.logger.info(`[claude-code] Reconciled stale state (threads=${threadsFixed}, artifacts=${artifactsFixed})`);
  }

  return { success: true, threadsFixed, artifactsFixed };
}
