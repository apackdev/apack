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

const KEPT_VIEWS = ['list', 'kanban', 'dashboard'] as const;
type KeptView = (typeof KEPT_VIEWS)[number];

/**
 * What this surface opens with: the view that was open last, but for the page of a thread, which it leaves out. The form of a
 * new thread is there again only where it was left open, with the thread that the new one is to stand under
 */
export function keptView(): { at: KeptView | 'create'; parentThreadId?: string } {
  try {
    const form = storage.get('form');
    if (form !== null) return { at: 'create', parentThreadId: form || undefined };
    const name = storage.get('view');
    return { at: KEPT_VIEWS.find((view) => view === name) ?? 'list' };
  } catch {}
  return { at: 'list' };
}

export function keepView(view: KeptView): void {
  try {
    storage.set('view', view);
  } catch {}
  letGoOfForm();
}

/** Says that the form of a new thread is open */
export function keepForm(parentThreadId = ''): void {
  try {
    storage.set('form', parentThreadId);
  } catch {}
}

/** Says that it isn't any more: the thread was made, or given up, or something else was opened */
export function letGoOfForm(): void {
  try {
    storage.remove('form');
  } catch {}
}
