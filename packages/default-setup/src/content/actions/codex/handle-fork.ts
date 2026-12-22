/** CDX: Handle Fork — create an app-server fork for a newly forked app thread. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { ensureSessionMarker, getCodexState, persistCodexState, dequeueMessage, updateChatState } from './_helpers/thread-context.ts';
import { replayQueuedMessage } from './_helpers/queued-message.ts';
import { messageOf } from '../_helpers/error-message.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Fork',
  description: 'Copies Codex thread state to an apack fork using Codex app-server thread/fork.',
  category: 'codex',
  input: {
    sourceThreadId: { type: 'string', required: true },
    sourceMessageId: { type: 'string', required: false },
    newThreadId: { type: 'string', required: true },
    sourceUserMessagesAfterFork: { type: 'number', required: false },
  },
};

interface HandleForkParams {
  sourceThreadId: EntityId;
  sourceMessageId?: string;
  newThreadId: EntityId;
  sourceUserMessagesAfterFork?: number;
}

export async function action(params: HandleForkParams, services: Services) {
  const { sourceThreadId, newThreadId, sourceUserMessagesAfterFork } = params;
  if (!sourceThreadId || !newThreadId) {
    if (newThreadId) {
      persistCodexState(services, newThreadId, { forkPending: undefined });
      const queued = dequeueMessage(services, newThreadId);
      if (queued) await replayQueuedMessage(services, newThreadId, queued, services.logger);
    }
    return { success: false, reason: 'missing sourceThreadId or newThreadId' };
  }

  const log = services.logger;
  const sourceState = getCodexState(services, sourceThreadId);
  if (!sourceState?.threadId) {
    persistCodexState(services, newThreadId, { forkPending: undefined });
    const queued = dequeueMessage(services, newThreadId);
    if (queued) await replayQueuedMessage(services, newThreadId, queued, log);
    return { success: true, copied: false, reason: 'no codex thread' };
  }

  try {
    const fork = await services.codex.forkThread({
      threadId: sourceState.threadId,
      cwd: sourceState.cwd,
      model: sourceState.model,
      sandbox: sourceState.sandbox ?? 'workspace-write',
      approvalsReviewer: sourceState.approvalMode ?? 'user',
    });
    const forkedCodexThreadId = fork.threadId;
    const rollbackTurns = Math.max(0, sourceUserMessagesAfterFork ?? 0);

    if (forkedCodexThreadId && rollbackTurns > 0) {
      await services.codex.rollbackThread({ threadId: forkedCodexThreadId, numTurns: rollbackTurns });
    }

    ensureSessionMarker(services, newThreadId);
    persistCodexState(services, newThreadId, {
      threadId: forkedCodexThreadId,
      cwd: fork.cwd || sourceState.cwd,
      model: fork.model || sourceState.model,
      approvalMode: sourceState.approvalMode ?? 'user',
      sandbox: sourceState.sandbox ?? 'workspace-write',
      startedAt: Date.now(),
      lastTurnAt: sourceState.lastTurnAt,
      turns: sourceState.turns,
      totalTokens: sourceState.totalTokens,
      chatState: 'idle',
      forkPending: undefined,
      pendingApproval: undefined,
      queuedMessage: undefined,
      turnId: undefined,
    });
    updateChatState(services, newThreadId, 'idle');

    const queued = dequeueMessage(services, newThreadId);
    if (queued) await replayQueuedMessage(services, newThreadId, queued, log);

    return { success: true, copied: true, codexThreadId: forkedCodexThreadId, rollbackTurns };
  } catch (error) {
    log.warn('[codex] fork failed', { sourceThreadId, newThreadId, error: messageOf(error) });
    persistCodexState(services, newThreadId, { forkPending: undefined });
    services.chat.sendBlockMessage({
      threadId: newThreadId,
      text: `⚠️ Codex fork setup failed — ${messageOf(error, 'unknown error')}. The visible thread was forked, but the next Codex message may start fresh.`,
      blocks: [],
      forkable: false,
    });
    const queued = dequeueMessage(services, newThreadId);
    if (queued) await replayQueuedMessage(services, newThreadId, queued, log);
    return { success: false, error: messageOf(error) };
  }
}
