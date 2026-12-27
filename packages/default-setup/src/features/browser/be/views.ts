// What a window follows of the browser.
import { query } from '#generated/ears.ts';
import type { BrowserWindow } from './types.ts';
import { suggestPages } from './visits.ts';

export const browserViews = {
  /** A window's tabs in their order, and the groups they are in */
  tabs: ({ window }: { window: BrowserWindow }) => {
    const tabs = query.of('BrowserTab').where('window', window).orderBy('place').all(['url', 'title', 'icon', 'isMuted', 'group']);
    const groups = [...new Set(tabs.flatMap((tab) => tab.group ?? []))];
    return { tabs, groups: query.ids(groups).ofType('BrowserGroup').all(['name', 'color', 'isCollapsed']) };
  },

  /** The bookmarks, in the order they were made */
  bookmarks: () => query.of('BrowserBookmark').orderBy('createdAt').all(['url', 'title', 'icon']),

  /** What the address bar suggests for what is typed. The window says what time it is, which nothing here may read. */
  suggestions: ({ typed, now }: { typed: string; now: number }) => suggestPages(typed, now),
};
