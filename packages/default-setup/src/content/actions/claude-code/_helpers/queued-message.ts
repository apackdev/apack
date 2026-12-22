/** The message that waits while a thread's turn runs, and its turn once that one is over */

import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import { dequeueMessage, persistClaudeState, updateChatState, type QueuedMessage } from './thread-context.ts';

/**
 * Gives the thread back at the end of its turn, and starts the message that
 * waited for it, if there is one. Does nothing for a turn someone else ended:
 * the thread is theirs. Returns whether a message was waiting.
 */
export async function giveThreadBack(services: Services, claim: TurnClaim): Promise<boolean> {
  if (!services.cli.claudeCode.holdsTurn(claim)) return false;
  const threadId = claim.threadId as EntityId;
  services.cli.claudeCode.releaseTurn(claim);
  persistClaudeState(services, threadId, { autoAcceptEdits: undefined, turnStage: undefined });
  const queued = dequeueMessage(services, threadId);
  if (queued) await replayQueuedMessage(services, threadId, queued);
  return !!queued;
}

/** Replay a previously-dequeued message by re-invoking the chat action. */
export async function replayQueuedMessage(
  services: Services,
  threadId: EntityId,
  queued: QueuedMessage,
): Promise<void> {
  const log = services.logger;
  log.debug('draining queued message', { threadId, textLen: queued.text?.length });
  if (queued.messageId) {
    services.chat.updateMessageState(queued.messageId as EntityId, { status: null });
  }

  try {
    await services.action.executeIfFound('Claude Code Chat', {
      threadId,
      text: queued.text,
      mode: queued.mode,
      phase: queued.phase,
      messageId: queued.messageId,
      references: queued.references,
    });
  } catch (drainErr) {
    // The replayed chat action threw before its own try/catch (placeholder /
    // artifact setup), which leaves chatState='working' behind with no turn
    // running. Normalise state and surface the failure to the thread.
    const message = (drainErr as Error)?.message || 'Queued message replay failed';
    log.error('queued message drain failed', { message, stack: (drainErr as Error)?.stack });
    updateChatState(services, threadId, 'idle');
    services.chat.sendBlockMessage({
      threadId,
      text: `⚠️ Couldn't handle queued message: ${message}`,
      blocks: [],
      forkable: false,
    });
  }
}
