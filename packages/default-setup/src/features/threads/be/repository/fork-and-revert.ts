// What was said up to a message, copied to another thread, and what was said from a message on, taken back.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { query, write } from '#generated/ears.ts';
import { blocksForCopy, discardBlocks } from './blocks.ts';
import { discardMessageText } from './message-text.ts';
import { addMessage, messagesOfThread } from './messages.ts';

/**
 * Copies a thread's messages to another, up to and with one of them, and answers each copy by what it is of. `turns` has the
 * turn a copy is of, by the one its message is of; the copy of any other message is of none
 */
export function copyMessagesUpTo({
  sourceThreadId,
  targetThreadId,
  upToMessageId,
  turns,
}: {
  sourceThreadId: IdOf;
  targetThreadId: IdOf;
  upToMessageId: string;
  turns?: ReadonlyMap<IdOf, IdOf>;
}): Map<IdOf, IdOf> {
  const copies = new Map<IdOf, IdOf>();
  for (const message of messagesOfThread(sourceThreadId)) {
    const { id, text, sender, blocks, turn, status, forkable, references, isCommand, command, ...rest } = message;
    const { autoHide, asUser, asideText, asideContext, blockResponse, responseTimestamp } = rest;
    const copy = addMessage({
      threadId: targetThreadId,
      text,
      sender,
      forkable,
      references,
      isCommand,
      command,
      autoHide,
      asUser,
      asideText,
      asideContext,
      blockResponse,
      responseTimestamp,
      blocks: blocks && blocksForCopy(id),
      turn: turn && turns?.get(turn),
      // The agent was never given it, which its copy says too
      status: status === 'cancelled' ? status : undefined,
    });
    copies.set(id, copy.id);
    if (id === upToMessageId) break;
  }
  hideInCopies(copies);
  return copies;
}

/** A summary hides in the copy what it hides here. What one that was not copied hides is shown */
function hideInCopies(copies: ReadonlyMap<IdOf, IdOf>): void {
  for (const [source, copy] of copies) {
    for (const { id, compacted } of query.ids(source).out('compacts', 'Message').pick(['compacted'])) {
      const hidden = copies.get(id);
      if (!hidden) continue;
      write(copy).link('compacts', hidden);
      if (compacted) write(hidden).set('compacted', true);
    }
  }
}

/** Puts a message and all that was said after it in the trash */
export function softDeleteMessagesAfter({ threadId, messageId }: { threadId: IdOf; messageId: IdOf }): { deletedIds: IdOf[] } {
  const ids: IdOf[] = query.ids(threadId).out('contains', 'Message').ids();
  const first = ids.indexOf(messageId);
  if (first < 0) throw new RepositoryError(`Message ${messageId} not found in thread ${threadId}`, RepositoryErrorCode.NOT_FOUND);
  const deletedIds = ids.slice(first);
  const summedUp: IdOf[] = query.ids(deletedIds).out('compacts', 'Message').ids();
  for (const id of deletedIds) {
    discardBlocks(id, 'trash');
    discardMessageText(id);
    write(id).trash();
  }
  // What a summary hid is shown once no summary is left that hides it
  const kept = new Set(ids.slice(0, first));
  for (const id of new Set(summedUp)) {
    if (kept.has(id) && !query.ids(id).in('compacts', 'Message').exists()) write(id).set('compacted', false);
  }
  return { deletedIds };
}
