// What the lists of threads in one window share: what they leave out, and what is selected in them. The threads
// themselves are the view's (`../composables/useThreads.ts`), and what is done to them is commands
// (`../thread-actions.ts`).
import type { Read } from '@apackdev/state';
import type { ThreadFilter } from '#features/threads/be/thread-list.ts';
import { state } from '#generated/state.ts';
import type { ThreadsSettings } from '../../be/types.ts';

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
}

export type ThreadsCatalogEvent =
  | { type: 'SETTINGS_UPDATED'; settings: ThreadsSettings }
  | { type: 'SET_FILTER'; change: Partial<ListFilter> }
  /** Nothing that was chosen leaves a thread out any more. With nothing chosen, those under others are shown too */
  | { type: 'CLEAR_FILTER' }
  | { type: 'SELECT_THREADS'; ids: string[] };

const NO_CHOICE = { statuses: [], tags: [], states: [], text: '' };
export const FIRST_FILTER: ListFilter = { ...NO_CHOICE, archived: false, isRoot: true };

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

export const threadsCatalogState = state<{ data: ThreadsCatalogData }, ThreadsCatalogEvent>()({
  data: {
    settings: null,
    filter: FIRST_FILTER,
    selection: [],
  },
  on: {
    SETTINGS_UPDATED: ({ settings }, { data }) => {
      const isRoot = settings.showOnlyRootThreads;
      // The setting says how the list starts, and is followed when it is changed. Between, the header's own choice stays
      const isChanged = isRoot !== data.settings?.showOnlyRootThreads;
      return { data: { settings, ...(isChanged && { filter: { ...data.filter, isRoot } }) } };
    },
    SET_FILTER: ({ change }, { data }) => ({ data: { filter: { ...data.filter, ...change } } }),
    CLEAR_FILTER: (_event, { data: { filter } }) => ({
      data: { filter: { ...filter, ...NO_CHOICE, isRoot: filter.isRoot && isChosen(filter) } },
    }),
    SELECT_THREADS: ({ ids }) => ({ data: { selection: ids } }),
  },
});
