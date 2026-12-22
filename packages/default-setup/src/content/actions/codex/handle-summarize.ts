/** CDX: Handle Summarize — roll back and trigger Codex app-server compaction. */

import type { ActionMeta } from '@apackdev/sdk/build';
import type { Services, EntityId } from '#generated/services.ts';
import { createStreamWriter } from '../claude-code/_helpers/stream-writer.ts';
import { createToolActivityWriter } from '../claude-code/_helpers/tool-activity-writer.ts';
import { createThinkingWriter } from '../claude-code/_helpers/thinking-writer.ts';
import { createStreamConsumer } from './_helpers/stream-consumer.ts';
import { sendWaitingMessage } from './_helpers/queued-message.ts';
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
  const { threadId, messageId, deletedUserMessageCount } = params as {
    threadId: string;
    messageId?: string;
    deletedUserMessageCount?: number;
  };
  if (!threadId) return { success: false, reason: 'missing threadId' };

  const revert = await services.action.executeIfFound('CDX: Handle Revert', {
    threadId,
    messageId,
    deletedUserMessageCount,
  });

  const state = getCodexState(services, threadId);
  if (!state?.threadId) {
    services.chat.sendBlockMessage({
      threadId: threadId as EntityId,
      text: '⚠️ Nothing to summarize — no active Codex thread yet.',
      blocks: [],
      forkable: false,
    });
    return { success: false, reason: 'no codex thread', revert };
  }

  // Compacting is a turn of the thread's: a message sent meanwhile waits for it, and pausing ends it
  const claim = services.codex.claimTurn(threadId);
  if (!claim) {
    services.chat.sendBlockMessage({
      threadId: threadId as EntityId,
      text: '⚠️ Nothing was summarized — a turn is already running.',
      blocks: [],
      forkable: false,
    });
    return { success: false, reason: 'a turn is running', revert };
  }

  const currentMessageId = services.chat.sendBlockMessage({
    threadId: threadId as EntityId,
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

  persistCodexState(services, threadId, { turnId: undefined, stopRequested: undefined });
  updateChatState(services, threadId as EntityId, 'working');

  try {
    const { handlers } = createStreamConsumer(
      { services, threadId: threadId as EntityId, claim, codexThreadId: state.threadId, text: '/compact', isCompaction: true },
      { writer, toolActivity, thinking, messageId: currentMessageId },
    );
    services.codex.registerConsumer(state.threadId, handlers);
    await services.codex.compactThread(state.threadId);
    return { success: true, revert, compacting: true };
  } catch (error) {
    const failure = (error as Error)?.message;
    if (!services.codex.holdsTurn(claim)) return { success: false, reason: 'the turn was ended', revert };
    // The writer first: unregistering releases the consumer, whose own finalise would otherwise claim its
    // last word with an empty buffer and leave this message with no error on it. The thread too, or the consumer
    // completes the turn, and takes the error for the summary that hides every message before it
    writer.finalize(`⚠️ Codex summarize failed — ${failure || 'unknown error'}.`);
    services.codex.releaseTurn(claim);
    try {
      services.codex.unregisterConsumer(state.threadId);
    } catch {
      /* ok */
    }
    updateChatState(services, threadId as EntityId, 'error');
    await sendWaitingMessage(services, threadId as EntityId);
    return { success: false, error: failure, revert };
  }
}
