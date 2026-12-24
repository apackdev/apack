// The threads' reads and writes, as the rest of the pack and the user's scripts call them. Each file beside this one has one
// part of them: threads and their links, what is said in one and the rows a message is made of, summaries, what a search
// finds, and a conversation copied or taken back.
import { settingsOf } from '#generated/settings.ts';
import { listThreads } from '../thread-list.ts';
import type { ChatStart } from '../types.ts';
import { createArtifact, threadArtifacts, updateArtifact } from './artifacts.ts';
import * as blocks from './blocks.ts';
import { copyMessagesUpTo, softDeleteMessagesAfter } from './fork-and-revert.ts';
import { appendMessageText, foldMessageText, foldStrandedMessageText } from './message-text.ts';
import * as messages from './messages.ts';
import { searchMessages } from './search.ts';
import { createMarkerMessage, toggleMarkerCompacted } from './summaries.ts';

export { threadCommands, threadQueries } from './threads.ts';

export const chatQueries = {
  searchMessages,
  threadArtifacts,
  messagePage: messages.messagePage,
  messageById: messages.messageById,
  messagesOfTurn: messages.messagesOfTurn,
  blocksOf: blocks.blocksOf,
  blocksForCopy: blocks.blocksForCopy,
  entryDetails: blocks.entryDetailsOf,

  /** What a window's chat starts from: the thread to open where the window has none of its own, and the threads settings */
  chatStart(): ChatStart {
    const settings = settingsOf('threads').get();
    const [current] = listThreads({ filter: { archived: false }, order: settings.recentThreadsSortOrder, limit: 1 }).threads;
    return { currentThreadId: current?.id ?? null, settings };
  },
} as const;

export const chatCommands = {
  addMessage: messages.addMessage,
  updateMessageState: messages.updateMessageState,
  updateMessageBlockResponse: messages.updateMessageBlockResponse,
  deleteMessage: messages.deleteMessage,
  appendMessageText,
  foldMessageText,
  foldStrandedMessageText,

  writeMessageBlocks: blocks.createBlocks,
  writeMessageBlock: blocks.writeMessageBlock,
  changeBlockProps: blocks.changeBlockProps,
  removeMessageBlock: blocks.removeMessageBlock,
  appendMessageBlockText: blocks.appendMessageBlockText,
  writeToolEntry: blocks.writeToolEntry,
  compactMessageBlock: blocks.compactMessageBlock,

  createMarkerMessage,
  toggleMarkerCompacted,
  copyMessagesUpTo,
  softDeleteMessagesAfter,

  createArtifact,
  updateArtifact,
} as const;
