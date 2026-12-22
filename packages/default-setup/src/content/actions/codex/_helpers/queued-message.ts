/** The message that waits while a thread's turn runs, and its turn once that one is over */

import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import { dequeueMessage, persistCodexState, updateChatState, type QueuedMessage } from './thread-context.ts';

/**
 * Gives the thread back at the end of its turn, and starts the message that waited for it, if there is one. Does
 * nothing for a turn someone else ended: the thread is theirs.
 */
export async function giveThreadBack(services: Services, claim: TurnClaim): Promise<void> {
  if (!services.codex.holdsTurn(claim)) return;
  const threadId = claim.threadId as EntityId;
  services.codex.releaseTurn(claim);
  persistCodexState(services, threadId, { turnId: undefined, stopRequested: undefined });
  await sendWaitingMessage(services, threadId);
}

/** Starts the message that waited for a turn now over, if there is one */
export async function sendWaitingMessage(services: Services, threadId: EntityId): Promise<void> {
  const queued = dequeueMessage(services, threadId);
  if (queued) await replayQueuedMessage(services, threadId, queued);
}

export async function replayQueuedMessage(
  services: Services,
  threadId: EntityId,
  queued: QueuedMessage,
): Promise<void> {
  const log = services.logger;
  log.info('[codex consumer] replaying queued message', { threadId });
  if (queued.messageId) {
    services.chat.updateMessageState(queued.messageId as EntityId, { status: null });
  }

  try {
    await services.action.executeIfFound('Codex Chat', {
      threadId,
      text: queued.text,
      mode: queued.mode || 'Codex',
      phase: queued.phase,
      messageId: queued.messageId,
      references: queued.references,
    });
  } catch (drainErr) {
    const message = (drainErr as Error)?.message || 'Queued message replay failed';
    log.error('[codex consumer] queued message drain failed', { message, stack: (drainErr as Error)?.stack });
    updateChatState(services, threadId, 'idle');
    services.chat.sendBlockMessage({
      threadId,
      text: `⚠️ Couldn't handle queued message: ${message}`,
      blocks: [],
      forkable: false,
    });
  }
}
