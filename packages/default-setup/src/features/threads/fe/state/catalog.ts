// What the lists of threads in one window share: what they leave out, what is selected in them, and what a flow shows on a
// thread for a while. The threads themselves are the view's (`../composables/useThreads.ts`), and what is done to them is
// commands (`../thread-actions.ts`).
import type { Read } from '@apackdev/state';
import type { ThreadFilter } from '#features/threads/be/thread-list.ts';
import { state, type PackNet } from '#generated/state.ts';
import type { ThreadsSettings } from '#generated/types.ts';

type ThreadsAsks = PackNet['systems']['threads']['asks'];

/** What the list and the board show, by what a person chose in their header */
export interface ListFilter {
  /** The archived threads, in place of the others */
  archived: boolean;
  statuses: string[];
  tags: string[];
  states: string[];
  text: string;
  /** Only the threads that stand under no other. The board shows those under their status all the same */
  isRoot: boolean;
}

export interface ThreadsCatalogData {
  settings: ThreadsSettings | null;
  filter: ListFilter;
  selection: string[];
  /** By thread: the state a flow shows on it, until then */
  chatStateOverrides: Record<string, { id: string; expiresAt: number }>;
  threadsImport: { status: 'idle' | 'importing' | 'success' | 'error'; errors: string[]; importedCount: number };
  threadsExport: { status: 'idle' | 'exporting' | 'success' | 'error'; errors: string[]; filePath: string; threadCount: number };
}

export type ThreadsCatalogEvent =
  | { type: 'SETTINGS_UPDATED'; settings: ThreadsSettings }
  | { type: 'FLASH_CHAT_STATE'; threadId: string; stateId: string; durationMs?: number }
  | { type: 'SET_FILTER'; change: Partial<ListFilter> }
  /** Nothing that was chosen leaves a thread out any more. With nothing chosen, those under others are shown too */
  | { type: 'CLEAR_FILTER' }
  | { type: 'SELECT_THREADS'; ids: string[] }
  | { type: 'THREADS.IMPORT'; directory: string }
  | { type: 'THREADS.RESET_IMPORT_STATUS' }
  | { type: 'THREADS.EXPORT'; directory: string }
  | { type: 'THREADS.RESET_EXPORT_STATUS' };

type ThreadsCatalogShape = {
  data: ThreadsCatalogData;
  arms: { chatStateOverride: { readonly each: 'at arm' } };
  calls: {
    imported: { readonly many: ThreadsAsks['import']['args'] };
    exported: { readonly many: ThreadsAsks['export']['args'] };
  };
};

const NO_CHOICE = { statuses: [], tags: [], states: [], text: '' };
export const FIRST_FILTER: ListFilter = { ...NO_CHOICE, archived: false, isRoot: true };
const NO_IMPORT = { status: 'idle' as const, errors: [], importedCount: 0 };
const NO_EXPORT = { status: 'idle' as const, errors: [], filePath: '', threadCount: 0 };

/** Whether anything was chosen that leaves threads out */
export const isChosen = ({ statuses, tags, states, text }: Read<ListFilter>): boolean =>
  statuses.length + tags.length + states.length > 0 || text.trim() !== '';

/** The filter as the view of threads takes it. In the archive a thread is found whatever it stands under */
export const threadFilter = ({ archived, statuses, tags, states, text, isRoot }: Read<ListFilter>): ThreadFilter => ({
  archived,
  ...(statuses.length > 0 && { statuses }),
  ...(tags.length > 0 && { tags }),
  ...(states.length > 0 && { states }),
  ...(text.trim() && { text }),
  ...(isRoot && !archived && { isRoot }),
});

export const threadsCatalogState = state<ThreadsCatalogShape, ThreadsCatalogEvent>()({
  data: {
    settings: null,
    filter: FIRST_FILTER,
    selection: [],
    chatStateOverrides: {},
    threadsImport: NO_IMPORT,
    threadsExport: NO_EXPORT,
  },
  arms: ({ each }) => ({
    chatStateOverride: each({
      expired: ({ key: threadId, data }) => {
        const { [threadId]: _over, ...chatStateOverrides } = data.chatStateOverrides;
        return { data: { chatStateOverrides } };
      },
    }),
  }),
  calls: ({ many }) => ({
    imported: many('threads', 'import', {
      done: (outcome) => ({
        data: {
          threadsImport: outcome.ok
            ? { status: 'success' as const, errors: outcome.value.errors, importedCount: outcome.value.count }
            : { status: 'error' as const, errors: outcome.failure.message.split('\n'), importedCount: 0 },
        },
      }),
    }),
    exported: many('threads', 'export', {
      done: (outcome) => ({
        data: {
          threadsExport: outcome.ok
            ? { status: 'success' as const, errors: [], ...outcome.value }
            : { status: 'error' as const, errors: [outcome.failure.message], filePath: '', threadCount: 0 },
        },
      }),
    }),
  }),
  on: {
    SETTINGS_UPDATED: ({ settings }, { data }) => {
      const isRoot = settings.showOnlyRootThreads;
      // The setting says how the list starts, and is followed when it is changed. Between, the header's own choice stays
      const isChanged = isRoot !== data.settings?.showOnlyRootThreads;
      return { data: { settings, ...(isChanged && { filter: { ...data.filter, isRoot } }) } };
    },
    FLASH_CHAT_STATE: ({ threadId, stateId, durationMs = 3000 }, { data, now, arm }) => {
      arm('chatStateOverride', threadId, durationMs);
      return { data: { chatStateOverrides: { ...data.chatStateOverrides, [threadId]: { id: stateId, expiresAt: now + durationMs } } } };
    },
    SET_FILTER: ({ change }, { data }) => ({ data: { filter: { ...data.filter, ...change } } }),
    CLEAR_FILTER: (_event, { data: { filter } }) => ({
      data: { filter: { ...filter, ...NO_CHOICE, isRoot: filter.isRoot && isChosen(filter) } },
    }),
    SELECT_THREADS: ({ ids }) => ({ data: { selection: ids } }),
    'THREADS.IMPORT': ({ directory }, { data, call }) => {
      call('imported', { directory });
      return { data: { threadsImport: { ...data.threadsImport, status: 'importing' } } };
    },
    'THREADS.RESET_IMPORT_STATUS': () => ({ data: { threadsImport: NO_IMPORT } }),
    'THREADS.EXPORT': ({ directory }, { data, call }) => {
      call('exported', { directory });
      return { data: { threadsExport: { ...data.threadsExport, status: 'exporting' } } };
    },
    'THREADS.RESET_EXPORT_STATUS': () => ({ data: { threadsExport: NO_EXPORT } }),
  },
});
