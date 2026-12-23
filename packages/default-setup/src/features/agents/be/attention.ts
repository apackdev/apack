// What the agents ask of the person, wherever they are in the app. A turn that ended is none of it: a thread has marks of
// its own for that.
import type { AttentionItem } from '@apackdev/sdk/define';
import { agentViews } from './views.ts';

export const agentAttention = (): AttentionItem[] =>
  agentViews.waiting().map(({ kind, threadId, topic, messageId, blockId, title, since }) => ({
    id: blockId,
    // A plan is let go ahead as an action is
    reason: kind === 'permission' || kind === 'plan' ? 'permission' : 'question',
    title: topic || 'Untitled thread',
    ...(title && { detail: title }),
    since,
    surface: 'threads',
    open: { type: 'OPEN_MESSAGE', threadId, messageId },
  }));
