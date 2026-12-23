/** CDX: Handle Summarize — roll back and trigger Codex app-server compaction. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import type { TurnClaim } from '#features/code/be/services/claude-code/turn-slots.ts';
import { createStreamWriter } from '../claude-code/_helpers/stream-writer.ts';
import { createToolActivityWriter } from '../claude-code/_helpers/tool-activity-writer.ts';
import { createThinkingWriter } from '../claude-code/_helpers/thinking-writer.ts';
import { createStreamConsumer } from './_helpers/stream-consumer.ts';
import { giveThreadBack, sendWaitingMessage } from './_helpers/queued-message.ts';
import { rollBackHistory, takeThread } from './_helpers/revert.ts';
import { getCodexState, persistCodexState, updateChatState } from './_helpers/thread-context.ts';

export const meta: ActionMeta = {
  label: 'CDX: Handle Summarize',
  description: 'Rolls back Codex history and starts Codex app-server compaction.',
  category: 'codex',
  input: {
    threadId: { type: 'string', required: true },
    messageId: { type: 'string', required: true },
    deletedUserMessageCount: { type: 'number', required: false },
  },
};

export async function action(params: Record<string, unknown>, services: Services) {
  const { threadId, deletedUserMessageCount } = params as {
    threadId: string;
    messageId?: string;
    deletedUserMessageCount?: number;
  };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  // Compacting is a turn of the thread's, and so is the rollback before it: a message sent meanwhile waits for the
  // summary, and pausing ends it
  const claim = takeThread(services, threadId);
  let compacting = false;
  try {
    const revert = await rollBackHistory(services, threadId, deletedUserMessageCount);
    if (!services.codex.holdsTurn(claim) || getCodexState(services, threadId)?.stopRequested) {
      return { success: false, reason: 'the turn was ended', revert };
    }

    const codexThreadId = getCodexState(services, threadId)?.threadId;
    if (!codexThreadId) {
      services.chat.sendBlockMessage({
        threadId: threadId as EntityId,
        text: '⚠️ Nothing to summarize — no active Codex thread yet.',
        blocks: [],
        forkable: false,
      });
      return { success: false, reason: 'no codex thread', revert };
    }

    const started = await startCompacting(services, claim, codexThreadId);
    compacting = started.success;
    return { ...started, revert };
  } finally {
    // The stream consumer gives the thread back once there is a summary
    if (!compacting) await giveThreadBack(services, claim);
  }
}

/** Asks for the summary, on a thread that is held, and hands what comes of it to a consumer */
async function startCompacting(services: Services, claim: TurnClaim, codexThreadId: string) {
  const threadId = claim.threadId as EntityId;
  const currentMessageId = services.chat.sendBlockMessage({
    threadId,
    text: 'Compacting…',
    blocks: [],
    forkable: false,
    autoHide: true,
    asUser: true,
    asideContext: 'Summarize from here',
  }).messageId;

  const thinking = createThinkingWriter(services, currentMessageId);
  const writer = createStreamWriter(services, currentMessageId);
  const toolActivity = createToolActivityWriter(services, currentMessageId, {});

  persistCodexState(services, threadId, { turnId: undefined });
  updateChatState(services, threadId, 'working');

  try {
    const { handlers } = createStreamConsumer(
      { services, threadId, claim, codexThreadId, text: '/compact', isCompaction: true },
      { writer, toolActivity, thinking, messageId: currentMessageId },
    );
    services.codex.registerConsumer(codexThreadId, handlers);
    await services.codex.compactThread(codexThreadId);
    return { success: true, compacting: true };
  } catch (error) {
    const failure = (error as Error)?.message;
    if (!services.codex.holdsTurn(claim)) return { success: false, reason: 'the turn was ended' };
    // The writer first: unregistering releases the consumer, whose own finalise would otherwise claim its
    // last word with an empty buffer and leave this message with no error on it. The thread too, or the consumer
    // completes the turn, and takes the error for the summary that hides every message before it
    writer.finalize(`⚠️ Codex summarize failed — ${failure || 'unknown error'}.`);
    services.codex.releaseTurn(claim);
    try {
      services.codex.unregisterConsumer(codexThreadId);
    } catch {
      /* ok */
    }
    updateChatState(services, threadId, 'error');
    await sendWaitingMessage(services, threadId);
    return { success: false, error: failure };
  }
}
