/** Turning a thread back to an earlier message: the thread held while that is done, and the app server's history cut */

import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import { getCodexState, killTurn, persistCodexState, updateChatState } from './thread-context.ts';

/**
 * Ends the thread's turn and takes the thread, as a turn does: a message sent before `giveThreadBack` waits for it, and
 * runs on the conversation as it is left. Ending the turn frees the thread at once, so there is a claim to take
 */
export function takeThread(services: Services, threadId: string): TurnClaim {
  killTurn(services, threadId);
  // A stop asked of an earlier turn is not one of what the thread is held for
  persistCodexState(services, threadId, { stopRequested: undefined });
  const claim = services.codex.claimTurn(threadId);
  if (!claim) throw new Error('The thread has a turn that could not be ended');
  return claim;
}

function isCodexThreadNotFound(error: unknown): boolean {
  const message = String((error as Error | undefined)?.message || error || '').toLowerCase();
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

/** Takes as many turns off the end of the app server's thread as user messages were taken off ours */
export async function rollBackHistory(services: Services, threadId: string, deletedUserMessageCount: number | undefined) {
  const codexThreadId = getCodexState(services, threadId)?.threadId;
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
    const reason = (error as Error)?.message;
    if (isCodexThreadNotFound(error)) {
      services.logger.warn('[codex] rollback skipped; codex thread was not found', {
        threadId,
        codexThreadId,
        numTurns,
        error: reason,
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

    services.logger.warn('[codex] rollback failed', { threadId, codexThreadId, numTurns, error: reason });
    updateChatState(services, threadId as EntityId, 'error');
    sendRollbackFailureMessage(services, threadId, reason || 'unknown error');
    return { success: false, error: reason, numTurns };
  }
}
