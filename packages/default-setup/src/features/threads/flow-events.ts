import { id, json, object, text } from '@apackdev/sdk/define';
import type { BlockResponse } from './be/types.ts';

export const flowEvents = {
  'thread.created': object({ threadId: id(), topic: text() }, { label: 'A thread was created' }),
  'thread.status.changed': object(
    { threadId: id(), status: text() },
    { label: "A thread's status changed", help: 'Where you gave it another.' },
  ),
  'interactive.message.response': object(
    { threadId: id(), messageId: id(), response: json<BlockResponse>() },
    { label: 'You answered in a chat', help: 'What a flow or an action asked there, with buttons or a field.' },
  ),
};
