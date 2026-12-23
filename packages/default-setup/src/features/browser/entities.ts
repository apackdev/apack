import { bool, choice, entity, id, number, optional, type RowOf, text } from '@apackdev/sdk/define';

export const BrowserTab = entity(
  {
    window: choice({ options: ['main', 'popout'] }),
    /** Its place among the tabs of its window */
    place: number(),
    /** Where its page is, and '' before it has one */
    url: text(),
    /** What the page calls itself, and '' until it has said */
    title: text(),
    /** The address of the page's icon, and '' for a page without one */
    icon: text(),
    isMuted: bool(),
    group: optional(id('BrowserGroup')),
  },
  {
    indexed: ['window', 'group'],
  },
);
export type BrowserTab = RowOf<typeof BrowserTab>;

/** Tabs that stand together under a name. One without a tab left in it is gone. */
export const BrowserGroup = entity({
  name: text(),
  color: choice({ options: ['blue', 'orange', 'purple', 'green', 'red', 'teal', 'yellow', 'pink', 'gray'] }),
  isCollapsed: bool(),
});
export type BrowserGroup = RowOf<typeof BrowserGroup>;

export const BrowserBookmark = entity(
  {
    url: text(),
    title: text(),
    icon: text(),
  },
  {
    indexed: ['url'],
  },
);
export type BrowserBookmark = RowOf<typeof BrowserBookmark>;

/** A page that was visited, however often: the address bar suggests from these */
export const BrowserVisit = entity(
  {
    /** What its addresses have in common (`pageKey`) */
    key: text(),
    url: text(),
    title: text(),
    icon: text(),
    visits: number(),
    /** How many of the visits began with its address being typed */
    typed: number(),
    visitedAt: number(),
  },
  {
    indexed: ['key', 'visitedAt'],
  },
);
export type BrowserVisit = RowOf<typeof BrowserVisit>;
