// What the browser keeps: the tabs of each of its windows, the groups they are in, the bookmarks, and the pages visited.
import type { TabGroupColor } from '@apackdev/sdk/fe';
import type { BaseEntity, EARS } from '#generated/ears.ts';

export type BrowserTabId = EARS.EntityId<EARS.Entity.BrowserTab>;
export type BrowserGroupId = EARS.EntityId<EARS.Entity.BrowserGroup>;

/** Whose tabs they are: the app's main window's, or those of the window the browser has to itself */
export type BrowserWindow = 'main' | 'popout';

export interface BrowserTab extends BaseEntity {
  entityType: EARS.Entity.BrowserTab;
  window: BrowserWindow;
  /** Its place among the tabs of its window */
  place: number;
  /** Where its page is, and '' before it has one */
  url: string;
  /** What the page calls itself, and '' until it has said */
  title: string;
  /** The address of the page's icon, and '' for a page without one */
  icon: string;
  isMuted: boolean;
  group?: BrowserGroupId;
}

/** Tabs that stand together under a name. One without a tab left in it is gone. */
export interface BrowserGroup extends BaseEntity {
  entityType: EARS.Entity.BrowserGroup;
  name: string;
  color: TabGroupColor;
  isCollapsed: boolean;
}

export interface BrowserBookmark extends BaseEntity {
  entityType: EARS.Entity.BrowserBookmark;
  url: string;
  title: string;
  icon: string;
}

/** A page that was visited, however often: the address bar suggests from these */
export interface BrowserVisit extends BaseEntity {
  entityType: EARS.Entity.BrowserVisit;
  /** What its addresses have in common (`pageKey`) */
  key: string;
  url: string;
  title: string;
  icon: string;
  visits: number;
  /** How many of the visits began with its address being typed */
  typed: number;
  visitedAt: number;
}

export type BrowserSettings = import('#generated/settings.ts').SettingsOf<'browser'>;
