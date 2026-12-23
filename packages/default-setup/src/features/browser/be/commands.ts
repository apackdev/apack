// What is done to the browser's tabs, groups and bookmarks. Each change is written as it is made, so a window finds its
// tabs as they were after any restart, and the main process holds nothing but their pages.
import type { TabGroupColor } from '@apackdev/sdk/fe';
import type { FeatureCommands } from '@apackdev/sdk/framework';
import { create, now, query, write } from '#generated/ears.ts';
import type { BrowserGroupId, BrowserTabId, BrowserWindow } from './types.ts';
import { countVisit, describeVisit, forgetVisits } from './visits.ts';

const tabsOf = (window: BrowserWindow) => query('BrowserTab').where('window', window).orderBy('place').pickAll();
// A page still says something, and a window still shows a tab, in the moment after it was closed
const tabById = (id: BrowserTabId) => query.ids(id).ofType('BrowserTab').pickOne();
const groupById = (id: BrowserGroupId) => query.ids(id).ofType('BrowserGroup').pickOne();

/** Puts tabs in this order, writing only those that stood elsewhere */
function place(ids: readonly BrowserTabId[]): void {
  for (const [at, id] of ids.entries()) if (tabById(id)?.place !== at) write(id).set('place', at);
}

/** Puts a tab in a group, or in none. One in a group that is gone is in none. */
function setGroup(id: BrowserTabId, group: BrowserGroupId | undefined): void {
  const known = group && groupById(group)?.id;
  if (tabById(id)?.group === known) return;
  if (known) write(id).set('group', known);
  else write(id).delete('group');
}

/** A group is gone with the last of its tabs */
function removeEmptyGroups(): void {
  for (const id of query('BrowserGroup').ids()) {
    if (query('BrowserTab').where('group', id).count() === 0) write(id).destroy();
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
  open: {
    run: ({ window, url = '', beside }: NewTab): BrowserTabId => {
      const ids = tabsOf(window).map((tab) => tab.id);
      const opener = beside && ids.includes(beside) ? tabById(beside) : undefined;
      const at = opener ? ids.indexOf(opener.id) + 1 : ids.length;
      const id = create('BrowserTab', { window, place: at, url, title: '', icon: '', isMuted: false }).id();
      setGroup(id, opener?.group);
      place(ids.toSpliced(at, 0, id));
      return id;
    },
  },

  close: {
    run: ({ ids }: { ids: readonly BrowserTabId[] }): void => {
      for (const id of ids) if (tabById(id)) write(id).destroy();
      removeEmptyGroups();
    },
  },

  /** Puts a window's tabs in this order, each in the group given with it. One that isn't among them stands after them. */
  arrange: {
    run: ({ window, tabs }: { window: BrowserWindow; tabs: readonly { id: BrowserTabId; group?: BrowserGroupId }[] }): void => {
      const standing = tabsOf(window).map((tab) => tab.id);
      const given = tabs.filter((tab) => standing.includes(tab.id));
      for (const { id, group } of given) setGroup(id, group);
      const ids = given.map((tab) => tab.id);
      place([...ids, ...standing.filter((id) => !ids.includes(id))]);
      removeEmptyGroups();
    },
  },

  mute: {
    run: ({ id, isMuted }: { id: BrowserTabId; isMuted: boolean }): void => {
      if (tabById(id)) write(id).set('isMuted', isMuted);
    },
  },

  /** What a tab's page says of itself: where it is, and how it looks. `visit` when it was gone to, typed or not. */
  page: {
    run: ({
      id,
      visit,
      ...said
    }: {
      id: BrowserTabId;
      url?: string;
      title?: string;
      icon?: string;
      visit?: 'typed' | 'followed';
    }): void => {
      const tab = tabById(id);
      if (!tab) return;
      write(id).setMany(said);
      const url = said.url ?? tab.url;
      if (visit) countVisit(url, visit === 'typed', now());
      const { title, icon } = said;
      if (title || icon) describeVisit(url, { ...(title && { title }), ...(icon && { icon }) });
    },
  },

  /** Puts a tab in a group of its own */
  group: {
    run: ({ tab, name, color }: { tab: BrowserTabId; name: string; color: TabGroupColor }): void => {
      if (!tabById(tab)) return;
      setGroup(tab, create('BrowserGroup', { name, color, isCollapsed: false }).id());
      removeEmptyGroups();
    },
  },

  changeGroup: {
    run: ({ id, changes }: { id: BrowserGroupId; changes: { name?: string; color?: TabGroupColor; isCollapsed?: boolean } }): void => {
      if (groupById(id)) write(id).setMany(changes);
    },
  },

  /** Takes a group away and leaves its tabs where they are */
  ungroup: {
    run: ({ id }: { id: BrowserGroupId }): void => {
      for (const tab of query('BrowserTab').where('group', id).ids()) setGroup(tab, undefined);
      removeEmptyGroups();
    },
  },

  bookmark: {
    run: ({ url, title, icon }: { url: string; title: string; icon: string }): void => {
      if (query('BrowserBookmark').where('url', url).count() === 0) create('BrowserBookmark', { url, title, icon });
    },
  },

  removeBookmark: {
    run: ({ url }: { url: string }): void => {
      for (const id of query('BrowserBookmark').where('url', url).ids()) write(id).destroy();
    },
  },

  /** Forgets every page that was visited, which leaves the tabs and the bookmarks */
  forgetVisits: { run: (): void => forgetVisits() },
} satisfies FeatureCommands;
