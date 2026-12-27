// What is done to the browser's tabs, groups and bookmarks. Each change is written as it is made, so a window finds its
// tabs as they were after any restart, and the main process holds nothing but their pages.
import type { TabGroupColor } from '@apackdev/sdk/fe';
import { create, destroy, getField, now, query, update } from '#generated/ears.ts';
import type { BrowserGroupId, BrowserTabId, BrowserWindow } from './types.ts';
import { countVisit, describeVisit, forgetVisits } from './visits.ts';

const tabIdsOf = (window: BrowserWindow) => query.of('BrowserTab').where('window', window).orderBy('place').ids();
// A page still says something, and a window still shows a tab, in the moment after it was closed
const tabById = (id: BrowserTabId) => query.ids(id).ofType('BrowserTab').first();
const groupById = (id: BrowserGroupId) => query.ids(id).ofType('BrowserGroup').first();

/** Puts tabs in this order, writing only those that stood elsewhere */
function place(ids: readonly BrowserTabId[]): void {
  for (const [at, id] of ids.entries()) if (getField(id, 'place') !== at) update(id, { place: at });
}

/** Puts a tab in a group, or in none. One in a group that is gone is in none. */
function setGroup(id: BrowserTabId, group: BrowserGroupId | undefined): void {
  const known = group && groupById(group)?.id;
  if (tabById(id)?.group !== known) update(id, { group: known ?? null });
}

/** A group is gone with the last of its tabs */
function removeEmptyGroups(): void {
  for (const id of query.of('BrowserGroup').ids()) {
    if (!query.of('BrowserTab').where('group', id).exists()) destroy(id);
  }
}

interface NewTab {
  window: BrowserWindow;
  url?: string;
  beside?: BrowserTabId;
}

export const browserCommands = {
  /**
   * Opens a tab, which is empty without a `url`. It stands beside the tab given, in the group of that one, or else after
   * all of them.
   */
  open: ({ window, url = '', beside }: NewTab): BrowserTabId => {
    const ids = tabIdsOf(window);
    const opener = beside && ids.includes(beside) ? tabById(beside) : undefined;
    const at = opener ? ids.indexOf(opener.id) + 1 : ids.length;
    const id = create('BrowserTab', { window, place: at, url, title: '', icon: '', isMuted: false });
    setGroup(id, opener?.group);
    place(ids.toSpliced(at, 0, id));
    return id;
  },

  close: ({ ids }: { ids: readonly BrowserTabId[] }): void => {
    for (const id of ids) if (tabById(id)) destroy(id);
    removeEmptyGroups();
  },

  /** Puts a window's tabs in this order, each in the group given with it. One that isn't among them stands after them. */
  arrange: ({ window, tabs }: { window: BrowserWindow; tabs: readonly { id: BrowserTabId; group?: BrowserGroupId }[] }): void => {
    const standing = tabIdsOf(window);
    const given = tabs.filter((tab) => standing.includes(tab.id));
    for (const { id, group } of given) setGroup(id, group);
    const ids = given.map((tab) => tab.id);
    place([...ids, ...standing.filter((id) => !ids.includes(id))]);
    removeEmptyGroups();
  },

  mute: ({ id, isMuted }: { id: BrowserTabId; isMuted: boolean }): void => {
    if (tabById(id)) update(id, { isMuted });
  },

  /** What a tab's page says of itself: where it is, and how it looks. `visit` when it was gone to, typed or not. */
  page: ({ id, visit, ...said }: { id: BrowserTabId; url?: string; title?: string; icon?: string; visit?: 'typed' | 'followed' }): void => {
    const tab = tabById(id);
    if (!tab) return;
    update(id, said);
    const url = said.url ?? tab.url;
    if (visit) countVisit(url, visit === 'typed', now());
    const { title, icon } = said;
    if (title || icon) describeVisit(url, { ...(title && { title }), ...(icon && { icon }) });
  },

  /** Puts a tab in a group of its own */
  group: ({ tab, name, color }: { tab: BrowserTabId; name: string; color: TabGroupColor }): void => {
    if (!tabById(tab)) return;
    setGroup(tab, create('BrowserGroup', { name, color, isCollapsed: false }));
    removeEmptyGroups();
  },

  changeGroup: ({
    id,
    changes,
  }: {
    id: BrowserGroupId;
    changes: { name?: string; color?: TabGroupColor; isCollapsed?: boolean };
  }): void => {
    if (groupById(id)) update(id, changes);
  },

  /** Takes a group away and leaves its tabs where they are */
  ungroup: ({ id }: { id: BrowserGroupId }): void => {
    for (const tab of query.of('BrowserTab').where('group', id).ids()) setGroup(tab, undefined);
    removeEmptyGroups();
  },

  bookmark: ({ url, title, icon }: { url: string; title: string; icon: string }): void => {
    if (!query.of('BrowserBookmark').where('url', url).exists()) create('BrowserBookmark', { url, title, icon });
  },

  removeBookmark: ({ url }: { url: string }): void => {
    for (const id of query.of('BrowserBookmark').where('url', url).ids()) destroy(id);
  },

  /** Forgets every page that was visited, which leaves the tabs and the bookmarks */
  forgetVisits: (): void => forgetVisits(),
};
