import type { Read } from '@apackdev/state';
import { surfaceStorage, type HotkeysMap } from '@apackdev/sdk/fe';
import { ref as featureRef } from '#generated/ref.ts';
import type { AgentThreadData, ThreadsSettings } from '../../be/types.ts';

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

export function getInitialView(): 'list' | 'kanban' | 'dashboard' {
  try {
    const stored = storage.get('view-preference');
    if (stored === 'kanban') return 'kanban';
    if (stored === 'dashboard') return 'dashboard';
  } catch {}
  return 'list';
}

export function persistListView() {
  try {
    storage.set('view-preference', 'list');
  } catch {}
}
export function persistKanbanView() {
  try {
    storage.set('view-preference', 'kanban');
  } catch {}
}
export function persistDashboardView() {
  try {
    storage.set('view-preference', 'dashboard');
  } catch {}
}

/** The shortcuts the settings have for the chat. One that was taken away is `null` */
export function hotkeysOf(settings: Read<ThreadsSettings> | undefined): HotkeysMap {
  return { ...settings?.chat.hotkeys };
}
