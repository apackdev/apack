import { broadcast } from '#generated/events.ts';
import { transact } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { chatCommands, threadCommands } from '../repository/index.ts';
import type {
  BlockConfig,
  BlockQuestion,
  BlockResponse,
  ThreadCreateData,
  StreamedText,
  ToolActivityEntry,
} from '#features/threads/be/types.ts';
import type { Message } from '../../entities.ts';

import { blockRegistry } from '@apackdev/sdk/blocks';
import { createLogger } from '@apackdev/sdk/logger';
import { errorMessage } from '@apackdev/sdk/utils/pure';

const logger = createLogger('chat');

/**
 * Block-based interaction helpers for creating composable messages
 *
 * These helpers make it easy to create messages using reusable blocks that can be
 * mixed and matched to create complex interactions. Every write here reaches a window through the threads views
 * (`be/views.ts`): the chat page lists the message, and its own view carries what it says.
 */

interface BlockMessageBase {
  threadId: IdOf;
  text: string;
  blocks: BlockConfig[];
  forkable?: boolean;
}

export type AutoHideOptions =
  | { autoHide: true; asUser: boolean; asideContext?: string }
  | { autoHide?: false; asUser?: undefined; asideContext?: undefined };

type BlockMessageOptions = BlockMessageBase & AutoHideOptions;

/**
 * Create a message with custom blocks (pure function)
 * Returns message data without side effects
 */
function createBlockMessage(options: BlockMessageOptions): {
  messageId: IdOf;
  threadId: IdOf;
  message: Message;
} {
  const { threadId, text, blocks, forkable, autoHide, asUser, asideContext } = options;

  const result = transact(() =>
    chatCommands.addMessage({
      threadId,
      text,
      sender: 'assistant',
      blocks,
      forkable,
      autoHide,
      asUser,
      asideContext,
    }),
  );

  // Construct message entity for return
  const message: Message = {
    id: result.id,
    entityType: 'Message',
    text: result.text,
    sender: result.sender as 'user' | 'assistant' | 'system',
    timestamp: result.timestamp,
    // The rows `addMessage` created, not the configs passed in: a block is addressed by its row
    blocks: result.blocks,
    createdAt: result.timestamp,
    updatedAt: result.timestamp,
    ...(forkable === false && { forkable }),
    ...(autoHide && { autoHide }),
    ...(asUser != null && { asUser }),
    ...(asideContext && { asideContext }),
  };

  return { messageId: result.id, threadId, message };
}

/** Send a message with custom blocks */
export function sendBlockMessage(options: BlockMessageOptions): { messageId: IdOf } {
  return { messageId: createBlockMessage(options).messageId };
}

/** Send a system message (non-interactive aside), shown as its blocks where it has any */
export function sendSystemMessage(options: { threadId: IdOf; text: string; blocks?: BlockConfig[] }): {
  messageId: IdOf;
} {
  const { threadId, text, blocks } = options;

  const result = transact(() =>
    chatCommands.addMessage({
      threadId,
      text,
      sender: 'system',
      blocks,
    }),
  );

  return { messageId: result.id };
}

/**
 * Create a choice interaction using blocks
 */
export function sendChoiceBlock(
  options: {
    threadId: IdOf;
    text: string;
    prompt: string;
    choices: Array<{ id: string; label: string; description?: string }>;
    multiSelect?: boolean;
    allowCustom?: boolean;
    compact?: boolean;
    displayText?: string;
    skipOption?: { id: string; label: string };
    forkable?: boolean;
  } & AutoHideOptions,
): { messageId: IdOf } {
  const {
    threadId,
    text,
    prompt,
    choices,
    multiSelect = false,
    allowCustom = false,
    compact,
    displayText,
    skipOption,
    forkable,
    autoHide,
    asUser,
    asideContext,
  } = options;

  const blocks: BlockConfig[] = [
    {
      type: 'prompt',
      props: { content: prompt },
    },
    {
      type: 'choice',
      props: { choices, multiSelect, allowCustom, compact, displayText, skipOption },
    },
  ];

  return sendBlockMessage({ threadId, text, blocks, forkable, autoHide, asUser, asideContext } as BlockMessageOptions);
}

/**
 * Create a question interaction — single question or multi-question wizard.
 * Single question = array with one item. Multi = step wizard in the frontend.
 * Answered with `{ answers }`, each by its question's id.
 */
export function sendQuestionBlock(
  options: {
    threadId: IdOf;
    text: string;
    prompt: string;
    questions: BlockQuestion[];
    forkable?: boolean;
  } & AutoHideOptions,
): { messageId: IdOf } {
  const { threadId, text, questions, forkable, autoHide, asUser, asideContext } = options;

  const blocks: BlockConfig[] = [
    {
      type: 'question',
      props: { questions },
    },
  ];

  return sendBlockMessage({ threadId, text, blocks, forkable, autoHide, asUser, asideContext } as BlockMessageOptions);
}

/**
 * Update message state with any mutable fields
 * Main interface for ad hoc message state updates (text, blocks, blockResponse, responseTimestamp): a window showing
 * the message sees it through the message's view, the one view a streamed reply re-runs
 *
 * @example
 * // Re-enable interactive blocks by clearing response
 * updateMessageState(messageId, {
 *   responseTimestamp: undefined,
 *   blockResponse: undefined
 * });
 *
 * @example
 * // Update message text
 * updateMessageState(messageId, {
 *   text: 'Updated message content'
 * });
 */
export function updateMessageState(
  messageId: IdOf,
  updates: Partial<Pick<Message, 'text' | 'blockResponse' | 'responseTimestamp' | 'status' | 'forkable' | 'compacted' | 'asideText'>>,
): void {
  try {
    transact(() => {
      chatCommands.updateMessageState({
        messageId,
        updates,
      });
    });
  } catch (err) {
    logger.error(`updateMessageState failed for ${messageId}`, { error: errorMessage(err) });
  }
}

/**
 * Writes one of a message's blocks, and answers the row it wrote.
 *
 * **A block is a row, so a write costs that block and nothing else.** It was a field — the whole `blocks`
 * array — and since an attribute is written whole, a 250ms tool-activity flush carried the accumulated
 * thinking text with it, at 170x what a turn left behind. It also meant each writer had to pass the other's
 * block or delete it, which is the coordination that no longer exists.
 *
 * Pass the `blockId` a previous write answered and this is one row by id, with no walk for the type. The
 * first write of a turn has none and creates the row.
 */
export function updateMessageBlock(messageId: IdOf, block: BlockConfig, blockId?: IdOf): IdOf | undefined {
  try {
    return transact(() => chatCommands.writeMessageBlock({ messageId, block, blockId }));
  } catch (err) {
    logger.error(`updateMessageBlock failed for ${messageId}`, { error: errorMessage(err) });
    return undefined;
  }
}

/**
 * Appends the next characters of a block's text to its row.
 *
 * **The durable half of a growing block, and the reason its interval is still worth having.** The feed
 * (`streamMessageBlockText`) carries growth to the windows as it arrives; this commits it, batched, so the
 * interval now decides how often a turn commits rather than how much of it is rewritten. A whole-text write
 * per flush is what made a turn cost 47.9x the text it left behind.
 *
 * `at` is where these characters start, so the row is spliced exactly as a window splices the feed.
 */
export function appendMessageBlockText(blockId: IdOf, at: number, text: string): void {
  try {
    transact(() => chatCommands.appendMessageBlockText({ blockId, at, text }));
  } catch (err) {
    logger.error(`appendMessageBlockText failed for ${blockId}`, { error: errorMessage(err) });
  }
}

/**
 * Appends the next characters of a message's own text, and folds when there are enough segments.
 *
 * The durable half of a streamed reply. The feed (`streamMessageText`) carries the characters to the
 * windows as they arrive; this commits them, so the interval decides how often a turn commits rather than
 * how much of the reply is written again.
 */
export function appendMessageText(messageId: IdOf, at: number, text: string): void {
  try {
    transact(() => chatCommands.appendMessageText({ messageId, at, text }));
  } catch (err) {
    logger.error(`appendMessageText failed for ${messageId}`, { error: errorMessage(err) });
  }
}

/**
 * Writes one of a block's tool entries, and answers its row.
 *
 * **The entries' half of what the segments did for the text.** An entry used to be a member of the
 * block's `props.entries`, written whole on every flush — and `details.output` holds the untruncated tool
 * result, so one read of a large file was written again once per later tool event. Writing the entry
 * alone costs that entry.
 *
 * Pass the row id a previous write answered and it is one row by id, with no walk for the entry.
 */
export function updateMessageToolEntry(blockId: IdOf, entry: ToolActivityEntry, entryRowId?: IdOf): IdOf | undefined {
  try {
    return transact(() => chatCommands.writeToolEntry({ blockId, entry, entryRowId }));
  } catch (err) {
    logger.error(`updateMessageToolEntry failed for ${blockId}`, { error: errorMessage(err) });
    return undefined;
  }
}

/**
 * Folds a block's children into it, so a finished block is one row again.
 *
 * The segments and entry rows under a block make a *turn's* writes cost what they write; once the turn is
 * over they are only cost, to every read of that message and to the store for as long as the thread lives.
 */
export function compactMessageBlock(blockId: IdOf): void {
  try {
    transact(() => chatCommands.compactMessageBlock({ blockId }));
  } catch (err) {
    logger.error(`compactMessageBlock failed for ${blockId}`, { error: errorMessage(err) });
  }
}

/**
 * Removes a message's block of that type.
 *
 * What a writer calls when its block should no longer be there — a tool-activity writer finalising with no
 * entries. It used to be written as a rewrite of the *surviving* blocks, so removing one rewrote the other.
 */
export function removeMessageBlock(messageId: IdOf, type: string): void {
  try {
    transact(() => chatCommands.removeMessageBlock({ messageId, type }));
  } catch (err) {
    logger.error(`removeMessageBlock failed for ${messageId}`, { error: errorMessage(err) });
  }
}

/**
 * Feeds the next characters of a message, or of a block of it, to every window. The row has them later, on a slower
 * clock (`appendMessageText`, `appendMessageBlockText`): what is written whole each time costs more the longer it gets.
 * Only text that grows goes this way. What changes, a block's label or its state, is the row's.
 */
export function streamText(streamed: StreamedText): void {
  broadcast('threads', { type: 'MESSAGE_TEXT_APPENDED', ...streamed });
}

/** Add several messages to a thread at once (a bulk import), moving its queued messages after them once */
export function addMessagesToThread(params: {
  threadId: IdOf;
  messages: Array<{
    text: string;
    sender: 'user' | 'assistant' | 'system' | 'marker';
    forkable?: boolean;
  }>;
}): void {
  transact(() => {
    params.messages.forEach((msg, at) => {
      chatCommands.addMessage({
        threadId: params.threadId,
        ...msg,
        skipRelink: at < params.messages.length - 1,
      });
    });
  });
}

/** Creates a thread, which no window shows until it is asked to (`showThread`) */
export function createThread(options: ThreadCreateData): { id: IdOf; shortCode: string; timestamp: number; status: string } {
  return transact(() => threadCommands.create(options));
}

/** Opens a thread in the chat of every window, for what no window asked for. One that opens it says that it is visited */
export function showThread(threadId: IdOf): void {
  broadcast('threads', { type: 'SHOW_THREAD', threadId });
}

// ─── Aside text generation ────────────────────────────────────────────────

/**
 * Generate a compact aside summary for a collapsed interactive message.
 * Pure function — no side effects.
 */
export function generateAsideText(message: Message, response: BlockResponse): string {
  // Derive a short context label from blocks (preferred) or message text (fallback).
  // tool-input blocks give us a clean tool name; prompt blocks are shorter than message.text.
  const toolInputBlock = message.blocks?.find((b) => b.type === 'tool-input');
  const promptBlock = message.blocks?.find((b) => b.type === 'prompt');
  const contextText =
    message.asideContext
    ?? toolInputBlock?.props?.toolName
    ?? (promptBlock?.props?.content ? truncate(String(promptBlock.props.content), 50) : null)
    ?? (message.text ? truncate(message.text, 50) : null);
  const context = contextText ? ` — ${contextText}` : '';

  // Cancelled
  if (response && typeof response === 'object' && 'cancelled' in response && response.cancelled) {
    return `Cancelled${context}`;
  }

  // Determine the primary interactive block type
  const primaryBlock = message.blocks?.find((b) =>
    ['approval', 'choice', 'text', 'question', 'file-picker', 'project-select'].includes(b.type),
  );

  if (!primaryBlock) {
    return truncate(message.text, 80);
  }

  const blockDef = blockRegistry.get(primaryBlock.type);
  if (blockDef?.be?.generateAsideText) {
    const result = blockDef.be.generateAsideText(primaryBlock, response, context);
    if (result !== null) return result;
  }

  switch (primaryBlock.type) {
    case 'approval': {
      if (typeof response === 'object' && response !== null && 'approved' in response) {
        const reason = 'reason' in response && response.reason ? `: ${truncate(String(response.reason), 30)}` : '';
        const outcome = response.approved ? `✓ Approved${reason}` : `✗ Denied${reason}`;
        return `${outcome}${context}`;
      }
      return truncate(message.text, 80);
    }

    case 'choice': {
      if (typeof response === 'string') {
        return `Selected: ${truncate(response, 40)}${context}`;
      }
      if (Array.isArray(response)) {
        return `Selected: ${truncate(response.join(', '), 40)}${context}`;
      }
      return truncate(message.text, 80);
    }

    case 'text': {
      if (typeof response === 'string') {
        return `Replied: ${truncate(response, 40)}${context}`;
      }
      return truncate(message.text, 80);
    }

    case 'question':
      return `Answered${context}`;

    case 'project-select':
    case 'file-picker': {
      const picked = typeof response === 'object' && !Array.isArray(response) && 'path' in response ? response.path : response;
      const filePath = typeof picked === 'string' ? picked : Array.isArray(picked) ? picked[0] : null;
      if (filePath) {
        return `Selected: ${truncate(String(filePath), 50)}${context}`;
      }
      if (Array.isArray(response)) {
        return `Selected ${response.length} file${response.length === 1 ? '' : 's'}${context}`;
      }
      return truncate(message.text, 80);
    }

    default:
      return truncate(message.text, 80);
  }
}

function truncate(text: string, maxLen: number): string {
  if (text.length <= maxLen) return text;
  return text.slice(0, maxLen - 1) + '…';
}

/** `services.chat`: what scripts say in a thread, ask there and show of it */
export const chatService = {
  sendBlockMessage,
  sendSystemMessage,
  sendChoiceBlock,
  sendQuestionBlock,
  updateMessageState,
  updateMessageBlock,
  addMessagesToThread,
  createThread,
  showThread,
};
