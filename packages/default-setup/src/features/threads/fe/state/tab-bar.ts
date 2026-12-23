// The threads that are open as tabs in one window, kept for when it opens again. How they stand is the window's own
// (`@apackdev/ui/tabs`). Whether one is pinned is its thread's, and a pinned thread is a tab in every window. With them goes
// what was made in the thread that is up, and which of it is looked at.
import type { Read } from '@apackdev/state';
import type { StripGroup, TabMove } from '@apackdev/ui/design/TabStrip';
import {
  changeGroup,
  closeTabs,
  dropTabs,
  groupTab,
  loadTabs,
  moveTabs,
  noTabs,
  openTab,
  saveTabs,
  ungroupTabs,
  type OpenTab,
  type Tabs,
} from '@apackdev/ui/tabs';
import type { ArtifactRow } from '#features/threads/be/artifacts.ts';
import type { ThreadRow } from '#features/threads/be/thread-list.ts';
import { state, type PackNet } from '#generated/state.ts';
import { isKept, tellFailure } from '../thread-actions.ts';
import { storage } from './shared.ts';

/** In place of an artifact's id: the thread's session with its agent, which is looked at beside what was made */
export const SESSION = 'session';

/** `id` is its thread's */
interface ThreadTab extends OpenTab {
  id: ThreadRow['id'];
}

export interface ThreadsTabBarData extends Tabs<ThreadTab> {
  /** The ids of the threads that are read, in one line, so that only another set of them is asked for anew */
  asked: string;
  /** By id, once they are read */
  threads: Record<string, ThreadRow>;
  /** Whether a thread is to be pinned, until it is */
  pinning: Record<string, boolean>;
  /** By thread, for those that were up */
  artifacts: Record<string, ArtifactRow[]>;
  /** By thread: the id of what is looked at, or `SESSION` */
  chosen: Record<string, string | undefined>;
  /** Whether these are the tabs that are kept, and not those of a popout */
  isKept: boolean;
}

/** The thread that was up is no longer a tab, and which one is up in its place, if any is */
export type ThreadsTabBarReport = { type: 'TAB_DROPPED'; threadId: string; next: string | undefined };

export type ThreadsTabBarEvent =
  | { type: 'KEEP_TABS' }
  /** Brings a thread's tab up, and opens it first where there is none */
  | { type: 'ENSURE_TAB'; threadId: string }
  /** The thread is gone */
  | { type: 'DROP_TAB'; threadId: string }
  | { type: 'CLOSE_TABS'; ids: readonly string[] }
  | { type: 'CLOSE_ACTIVE_TAB' }
  /** A thread that is no tab yet becomes one, here and with `GROUP_TAB` */
  | { type: 'MOVE_TABS'; move: TabMove }
  | { type: 'GROUP_TAB'; threadId: string; name?: string }
  | { type: 'CHANGE_TAB_GROUP'; id: string; change: Partial<Omit<StripGroup, 'id'>> }
  | { type: 'UNGROUP_TABS'; id: string }
  | { type: 'SELECT_ARTIFACT'; artifactId: string }
  | { type: 'SHOW_SESSION' };

type Pinning = PackNet['systems']['threads']['asks']['pin']['args'];

type ThreadsTabBarShape = {
  data: ThreadsTabBarData;
  reports: ThreadsTabBarReport;
  calls: { pin: { readonly many: Pinning } };
};

type Data = Read<ThreadsTabBarData>;

/** The tabs as they were kept last */
export const keptTabs = (): Tabs<ThreadTab> => loadTabs(storage, 'tabs', (row): row is ThreadTab => row.id !== '');

/** These tabs, and the threads to read for them */
const reading = (now: Tabs<ThreadTab>) => ({
  ...now,
  asked: now.tabs
    .map(({ id }) => id)
    .toSorted()
    .join(' '),
});

const isThere = ({ tabs }: Pick<Data, 'tabs'>, id: string): boolean => tabs.some((tab) => tab.id === id);

/** With a tab for a thread that has none, the one that is up staying up */
const withTab = (data: Data, id: string): Data =>
  isThere(data, id) ? data : { ...data, tabs: [...data.tabs, { id: id as ThreadTab['id'] }] };

/**
 * The tabs pinned as their threads are, or are to be. A group is pinned once all its threads are, and one of them that isn't
 * as the others leaves it: somebody pinned it, or no longer does, by itself
 */
function pinnedAsThreads(data: Data): Tabs<ThreadTab> {
  const { threads, pinning } = data;
  const tabs = data.tabs.map((tab) => ({
    ...tab,
    isPinned: (pinning[tab.id] ?? (threads[tab.id] ?? { pinned: tab.isPinned }).pinned) === true,
  }));
  const groups = data.groups.map((group) => {
    const [first, ...others] = tabs.filter((tab) => tab.group === group.id);
    return others.every(({ isPinned }) => isPinned === first.isPinned) ? { ...group, isPinned: first.isPinned } : group;
  });
  const isAsGroup = ({ group, isPinned }: ThreadTab) =>
    groups.some(({ id, isPinned: pinned }) => id === group && (pinned === true) === isPinned);
  return { ...data, groups, tabs: tabs.map((tab) => (isAsGroup(tab) ? tab : { ...tab, group: undefined })) };
}

/** Tells the chat of the tab that was up, where it went */
function told<T extends Tabs<ThreadTab>>(data: Data, now: T, report: (event: ThreadsTabBarReport) => void): T {
  if (data.active !== undefined && now.active !== data.active) report({ type: 'TAB_DROPPED', threadId: data.active, next: now.active });
  return now;
}

/** What closing tabs leaves. A pinned one is closed by unpinning it */
function close(ids: readonly string[], data: Data, report: (event: ThreadsTabBarReport) => void) {
  const threads = data.tabs.flatMap(({ id, isPinned }) => {
    const thread = data.threads[id];
    return thread && ids.includes(id) ? { ...thread, pinned: isPinned } : [];
  });
  return isKept('close', threads) ? undefined : { data: told(data, reading(closeTabs(data, ids, 'beside')), report) };
}

/** Puts the tabs as they are to stand, and pins the threads that stand pinned then, or no longer does */
function arrange(data: Data, now: Tabs<ThreadTab>, call: (name: 'pin', pinning: Pinning) => void): Partial<ThreadsTabBarData> {
  const wasPinned = (id: string) => data.tabs.find((tab) => tab.id === id)?.isPinned === true;
  const changed = now.tabs.filter(({ id, isPinned }) => (isPinned === true) !== wasPinned(id));
  const pinned = changed[0]?.isPinned === true;
  if (changed.length > 0) call('pin', { ids: changed.map(({ id }) => id), pinned });
  return { ...reading(now), pinning: { ...data.pinning, ...Object.fromEntries(changed.map(({ id }) => [id, pinned])) } };
}

/** Has this be looked at in the thread that is up */
const lookAt = ({ active, chosen }: Data, what: string) =>
  active === undefined ? undefined : { data: { chosen: { ...chosen, [active]: what } } };

export const threadsTabBarState = state<ThreadsTabBarShape, ThreadsTabBarEvent>()({
  data: { ...noTabs(), asked: '', threads: {}, pinning: {}, artifacts: {}, chosen: {}, isKept: false },

  run: () => ({ data: reading(keptTabs()) }),

  follows: (follow) => ({
    pinned: follow('threads', 'threads', {
      from: [],
      args: () => ({ filter: { pinned: true, archived: false }, order: 'created' as const }),
      updated: (update, { data }) => {
        if (!update.ok) return;
        const missing = update.value.threads.filter(({ id }) => !isThere(data, id) && data.pinning[id] !== false);
        const tabs = missing.map(({ id }) => ({ id, isPinned: true }));
        if (tabs.length > 0) return { data: reading({ ...data, tabs: [...data.tabs, ...tabs] }) };
      },
    }),
    open: follow('threads', 'threads', {
      from: ['asked'],
      args: ({ asked }) => asked !== '' && { filter: { ids: asked.split(' ') as ThreadTab['id'][] } },
      updated: (update, { data, report }) => {
        if (!update.ok) return;
        const threads = Object.fromEntries(update.value.threads.map((thread) => [thread.id, thread]));
        // Deleted, or put away: one that was archived already stays, as it was opened as that
        const isGone = ({ id }: ThreadTab) => !threads[id] || (threads[id].archived && data.threads[id] && !data.threads[id].archived);
        const gone = data.tabs.filter(isGone).map(({ id }) => id);
        const now = { ...data, ...told(data, dropTabs(data, gone), report), threads };
        // `asked` stays as it is: a thread that is gone is only left out of the answer
        return { data: { ...pinnedAsThreads(now), threads } };
      },
    }),
    artifacts: follow('threads', 'artifacts', {
      from: ['active'],
      args: ({ active }) => active !== undefined && { threadId: active },
      updated: (update, { data }) => {
        const { active } = data;
        if (!update.ok || active === undefined) return;
        const now = update.value;
        const before = data.artifacts[active];
        // Something new is looked at by itself, and what was chosen for as long as it is there
        const added = before && now.find(({ id }) => !before.some((known) => known.id === id));
        const chosen = data.chosen[active];
        const isThereStill = chosen === SESSION || now.some(({ id }) => id === chosen);
        const shown = added?.id ?? (isThereStill ? chosen : now[0]?.id);
        return { data: { artifacts: { ...data.artifacts, [active]: now }, chosen: { ...data.chosen, [active]: shown } } };
      },
    }),
  }),

  loads: (load) => ({
    kept: load({
      from: ['isKept', 'tabs', 'groups', 'active'],
      args: ({ isKept: isToKeep, tabs, groups, active }) => isToKeep && { ...noTabs(), tabs, groups, active },
      work: (tabs) => saveTabs(storage, 'tabs', tabs),
      done: () => {},
    }),
  }),

  calls: ({ many }) => ({
    pin: many('threads', 'pin', {
      done: (outcome, { data, input: { ids, pinned } }) => {
        if (!outcome.ok)
          tellFailure(
            pinned ? 'pin' : 'unpin',
            ids.flatMap((id) => data.threads[id] ?? []),
            outcome.failure,
          );
        const pinning = Object.fromEntries(Object.entries(data.pinning).filter(([id]) => !ids.some((other) => other === id)));
        return { data: { ...pinnedAsThreads({ ...data, pinning }), pinning } };
      },
    }),
  }),

  on: {
    KEEP_TABS: () => ({ data: { isKept: true } }),
    ENSURE_TAB: ({ threadId }, { data }) => ({ data: reading(openTab(data, { id: threadId as ThreadTab['id'] })) }),
    DROP_TAB: ({ threadId }, { data, report }) => ({ data: told(data, reading(dropTabs(data, [threadId])), report) }),
    CLOSE_TABS: ({ ids }, { data, report }) => close(ids, data, report),
    CLOSE_ACTIVE_TAB: (_event, { data, report }) => (data.active === undefined ? undefined : close([data.active], data, report)),
    MOVE_TABS: ({ move }, { data, call }) => ({
      data: arrange(data, moveTabs(move.isGroup ? data : withTab(data, move.id), move), call),
    }),
    GROUP_TAB: ({ threadId, name = 'New group' }, { data, call }) => ({
      data: arrange(data, groupTab(withTab(data, threadId), threadId, { id: crypto.randomUUID(), name }), call),
    }),
    CHANGE_TAB_GROUP: ({ id, change }, { data, call }) => ({ data: arrange(data, changeGroup(data, id, change), call) }),
    UNGROUP_TABS: ({ id }, { data }) => ({ data: reading(ungroupTabs(data, id)) }),
    SELECT_ARTIFACT: ({ artifactId }, { data }) => lookAt(data, artifactId),
    SHOW_SESSION: (_event, { data }) => lookAt(data, SESSION),
  },
});
