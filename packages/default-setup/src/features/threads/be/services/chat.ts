// What the pack and a person's own scripts say in a thread, ask there and show of it. A window reads each message through the
// threads' views, so a write is all there is to do; only text that is still growing is sent to the windows besides.
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { IdOf } from '@apackdev/sdk/define';
import { transact } from '#generated/ears.ts';
import { broadcast } from '#generated/events.ts';
import { chatCommands, threadCommands } from '../repository/index.ts';
import type { MessageChange, NewMessage } from '../repository/messages.ts';
import type { BlockConfig, BlockQuestion, StreamedText, ThreadCreateData, ToolActivityEntry } from '../types.ts';

const logger = createLogger('chat');

/** Whether a message folds up once it is answered: into a line of its own, or into one the user seems to have said */
export type AutoHideOptions =
  | { autoHide: true; asUser: boolean; asideContext?: string }
  | { autoHide?: false; asUser?: undefined; asideContext?: undefined };

type MessageOptions = Pick<NewMessage, 'threadId' | 'text' | 'forkable'> & AutoHideOptions;

/** Says something with blocks of one's own */
export function sendBlockMessage(message: MessageOptions & { blocks: BlockConfig[] }): { messageId: IdOf } {
  return add({ ...message, sender: 'assistant' });
}

/** Says something that is no part of the conversation, shown as its blocks where it has any */
export function sendSystemMessage(message: Pick<NewMessage, 'threadId' | 'text' | 'blocks'>): { messageId: IdOf } {
  return add({ ...message, sender: 'system' });
}

/** Has the user choose */
export function sendChoiceBlock({
  prompt,
  choices,
  multiSelect = false,
  allowCustom = false,
  compact,
  displayText,
  skipOption,
  ...message
}: MessageOptions & {
  prompt: string;
  choices: Array<{ id: string; label: string; description?: string }>;
  multiSelect?: boolean;
  allowCustom?: boolean;
  compact?: boolean;
  displayText?: string;
  skipOption?: { id: string; label: string };
}): { messageId: IdOf } {
  const choice = { choices, multiSelect, allowCustom, compact, displayText, skipOption };
  const blocks = [
    { type: 'prompt', props: { content: prompt } },
    { type: 'choice', props: choice },
  ];
  return add({ ...message, blocks, sender: 'assistant' });
}

/** Asks the user one question, or several one after the other. The answer is `{ answers }`, each by its question's id */
export function sendQuestionBlock({ questions, ...message }: MessageOptions & { questions: BlockQuestion[] }): { messageId: IdOf } {
  return add({ ...message, blocks: [{ type: 'question', props: { questions } }], sender: 'assistant' });
}

const add = (message: NewMessage): { messageId: IdOf } => ({ messageId: transact(() => chatCommands.addMessage(message)).id });

/** Adds many messages at once */
export function addMessagesToThread({
  threadId,
  messages,
}: {
  threadId: IdOf;
  messages: Array<Pick<NewMessage, 'text' | 'sender' | 'forkable'>>;
}): void {
  transact(() => {
    for (const [at, message] of messages.entries()) {
      chatCommands.addMessage({ threadId, ...message, skipRelink: at < messages.length - 1 });
    }
  });
}

/**
 * Changes a message.
 * @example
 * // Asks again what the user answered
 * updateMessageState(messageId, { responseTimestamp: undefined, blockResponse: undefined });
 */
export function updateMessageState(messageId: IdOf, updates: MessageChange): void {
  attempt('updateMessageState', messageId, () => chatCommands.updateMessageState({ messageId, updates }));
}

/** Writes a message's block of that type, or adds one, and answers its id. Given that id, a later write has nothing to look for */
export function updateMessageBlock(messageId: IdOf, block: BlockConfig, blockId?: IdOf): IdOf | undefined {
  return attempt('updateMessageBlock', messageId, () => chatCommands.writeMessageBlock({ messageId, block, blockId }));
}

/** Appends the next characters of a block's text, which start at `at` */
export function appendMessageBlockText(blockId: IdOf, at: number, text: string): void {
  attempt('appendMessageBlockText', blockId, () => chatCommands.appendMessageBlockText({ blockId, at, text }));
}

/** Appends the next characters of a message's text, which start at `at` */
export function appendMessageText(messageId: IdOf, at: number, text: string): void {
  attempt('appendMessageText', messageId, () => chatCommands.appendMessageText({ messageId, at, text }));
}

/** Writes a tool's use, or adds it, and answers its row. Given that row, a later write has nothing to look for */
export function updateMessageToolEntry(blockId: IdOf, entry: ToolActivityEntry, entryRowId?: IdOf): IdOf | undefined {
  return attempt('updateMessageToolEntry', blockId, () => chatCommands.writeToolEntry({ blockId, entry, entryRowId }));
}

/** Makes a block that has stopped growing one row again */
export function compactMessageBlock(blockId: IdOf): void {
  attempt('compactMessageBlock', blockId, () => chatCommands.compactMessageBlock({ blockId }));
}

/** Writes to a message that may be gone: the user can delete it while an agent writes it, which is no reason for its turn to fail */
function attempt<T>(what: string, id: IdOf, write: () => T): T | undefined {
  try {
    return transact(write);
  } catch (error) {
    logger.error(`${what} failed for ${id}`, { error: errorMessage(error) });
    return undefined;
  }
}

/**
 * Sends every window the next characters of a message, or of a block of it. Its row gets them later and less often, as a piece
 * of its own (`appendMessageText`, `appendMessageBlockText`). What changes and doesn't grow, such as a block's label, is the row's alone
 */
export function streamText(streamed: StreamedText): void {
  broadcast('threads', { type: 'MESSAGE_TEXT_APPENDED', ...streamed });
}

/** Creates a thread, which no window shows until it is asked to (`showThread`) */
export function createThread(options: ThreadCreateData): { id: IdOf; shortCode: string; timestamp: number; status: string } {
  return threadCommands.create(options);
}

/** Opens a thread in the chat of every window, for what no window asked for. One that opens it says that it is visited */
export function showThread(threadId: IdOf): void {
  broadcast('threads', { type: 'SHOW_THREAD', threadId });
}

/** `services.chat` */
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
