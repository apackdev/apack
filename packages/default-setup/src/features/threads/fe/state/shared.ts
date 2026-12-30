import { surfaceStorage } from '@apackdev/sdk/fe';
import { ref as featureRef } from '#generated/ref.ts';
import type { AgentThreadData } from '../../be/types.ts';

/** This surface's window storage: the prefix is its ref, so these names are scoped to it. */
export const storage = surfaceStorage(featureRef('threads'));

/** How many messages a page of the chat holds, and how many more each `LOAD_MORE_MESSAGES` asks for */
export const MESSAGE_PAGE_SIZE = 50;

export const defaultChatThread: AgentThreadData = {
  topic: '',
  instructions: '',
  status: 'backlog',
  timestamp: 0,
  chatState: 'idle',
};

const KEPT_VIEWS = ['list', 'kanban', 'dashboard', 'create'] as const;
type KeptView = (typeof KEPT_VIEWS)[number];

/** The view this surface was left at, which it opens with: for the form of a new thread, with the one it is to stand under */
export function keptView(): { at: KeptView; parentThreadId?: string } {
  try {
    const [name, parentThreadId] = storage.get('view')?.split(':') ?? [];
    const at = KEPT_VIEWS.find((view) => view === name);
    if (at) return { at, parentThreadId };
  } catch {}
  return { at: 'list' };
}

export function keepView(view: KeptView, parentThreadId?: string): void {
  try {
    storage.set('view', parentThreadId ? `${view}:${parentThreadId}` : view);
  } catch {}
}
