import { choice, id, json, list, object, optional, text } from '@apackdev/sdk/define';
import type { MessageReferences } from '#features/threads/be/types.ts';

const threadId = id('Thread');

const ofTurn = {
  threadId,
  turnId: id('Turn'),
  /** The agent, by its id */
  agent: text(),
};

/** What the user said, by the thread and the message it is in */
const ofMessage = {
  threadId,
  messageId: id('Message'),
  text: text(),
  /** The agent it was said to, by its id, and the mode that one is in; absent where it is in none of its own */
  agent: text(),
  mode: optional(text()),
  references: optional(json<MessageReferences>()),
};

export const flowEvents = {
  'user.message': object(ofMessage, { label: 'You sent a message', help: 'In a chat with an agent.' }),
  'user.command': object(
    { ...ofMessage, command: text({ help: 'The command, without the slash' }), text: text({ help: 'What you typed after the command' }) },
    { label: 'You used a slash command', help: 'In a chat with an agent.' },
  ),
  'agent.turn.started': object(ofTurn, { label: 'An agent started a turn', help: 'It begins to work on a message.' }),
  'agent.turn.asked': object(
    { ...ofTurn, request: choice({ options: ['permission', 'plan', 'question', 'input', 'folder', 'repository'] }) },
    { label: 'An agent needs you', help: 'It is waiting for your answer.' },
  ),
  'agent.turn.ended': object(
    { ...ofTurn, outcome: choice({ options: ['done', 'stopped', 'failed'] }), error: optional(text()) },
    { label: 'An agent finished a turn', help: 'It is done, was stopped, or failed.' },
  ),
  'thread.fork': object(
    { sourceThreadId: threadId, sourceMessageId: id('Message'), newThreadId: threadId },
    { label: 'A thread was forked', help: 'A new thread continues from one of its messages.' },
  ),
  'thread.revert': object(
    {
      threadId,
      messageId: id('Message'),
      kind: choice({ options: ['revert', 'rewind', 'summarize'] }),
      deletedMessageIds: list(text()),
    },
    { label: 'A conversation was reverted or summarized', help: 'From one of its messages on. Reverting may include the files.' },
  ),
};
