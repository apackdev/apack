/** CDX: Handle Revert — roll back Codex app-server history after an app revert. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { getCodexState, killTurn, persistCodexState, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Revert',
  description: 'Rolls back Codex thread history after visible messages are reverted.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    deletedUserMessageCount: { type: 'number', required: false },
  },
};

function isCodexThreadNotFound(error: unknown): boolean {
  const message = String((error as Error)?.message || error || '').toLowerCase();
  return message.includes('thread not found')
    || message.includes('thread_not_found')
    || /not found.*thread/.test(message);
}

function sendRollbackFailureMessage(services: Services, threadId: string, message: string): void {
  try {
    services.chat.sendBlockMessage({
      threadId: threadId as EntityId,
      text: `⚠️ Codex rollback failed — ${message}.`,
      blocks: [],
      forkable: false,
    });
  } catch (notifyError) {
    services.logger.warn('[codex] failed to notify rollback failure', {
      threadId,
      error: (notifyError as Error)?.message,
    });
  }
}

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, deletedUserMessageCount } = params as {
    threadId: string;
    messageId?: string;
    deletedUserMessageCount?: number;
  };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const state = getCodexState(services, threadId);
  killTurn(services, threadId);

  const codexThreadId = state?.threadId;
  const numTurns = Math.max(0, Number(deletedUserMessageCount ?? 0));
  if (!codexThreadId || numTurns < 1) {
    updateChatState(services, threadId as EntityId, 'idle');
    return { success: true, rolledBack: false, reason: !codexThreadId ? 'no codex thread' : 'no turns to roll back' };
  }

  try {
    const result = await services.codex.rollbackThread({ threadId: codexThreadId, numTurns });
    persistCodexState(services, threadId, {
      threadId: result.thread?.id ?? codexThreadId,
      turnId: undefined,
      pendingApproval: undefined,
    });
    updateChatState(services, threadId as EntityId, 'idle');
    return { success: true, rolledBack: true, numTurns };
  } catch (error) {
    const failure = (error as Error)?.message;
    if (isCodexThreadNotFound(error)) {
      services.logger.warn('[codex] rollback skipped; codex thread was not found', {
        threadId,
        codexThreadId,
        numTurns,
        error: failure,
      });
      persistCodexState(services, threadId, {
        threadId: undefined,
        turnId: undefined,
        pendingApproval: undefined,
        sessionError: undefined,
      });
      updateChatState(services, threadId as EntityId, 'idle');
      return {
        success: true,
        rolledBack: false,
        staleCodexThread: true,
        reason: 'codex thread not found',
        numTurns,
      };
    }

    services.logger.warn('[codex] rollback failed', { threadId, codexThreadId, numTurns, error: failure });
    updateChatState(services, threadId as EntityId, 'error');
    sendRollbackFailureMessage(services, threadId, failure || 'unknown error');
    return { success: false, error: failure, numTurns };
  }
}
