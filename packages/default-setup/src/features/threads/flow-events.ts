import { id, json, object, text } from '@apackdev/sdk/define';
import type { BlockResponse } from './be/types.ts';

const threadId = id('Thread');

export const flowEvents = {
  'thread.created': object({ threadId, topic: text() }, { label: 'A thread was created' }),
  'thread.status.changed': object(
    { threadId, status: text() },
    { label: "A thread's status changed", help: 'You gave the thread another status.' },
  ),
  'interactive.message.response': object(
    { threadId, messageId: id('Message'), response: json<BlockResponse>() },
    { label: 'You answered in a chat', help: 'You answered a question that a flow or an action asked in the chat.' },
  ),
};
