import { object, text } from '@apackdev/sdk/define';

const threadId = text({ label: 'Thread' });

export const flowEvents = {
  'thread.created': object({ threadId, topic: text({ label: 'Topic' }) }, { label: 'A thread was created' }),
  'thread.status.changed': object({ threadId, status: text({ label: 'Status' }) }, { label: 'A thread was given another status' }),
};
