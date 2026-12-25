// What the browser keeps: the tabs of each of its windows, the groups they are in, the bookmarks, and the pages visited.
import type { IdOf, Held } from '@apackdev/sdk/define';
import type { settings } from '../settings.ts';

export type BrowserTabId = IdOf<'BrowserTab'>;
export type BrowserGroupId = IdOf<'BrowserGroup'>;

/** Whose tabs they are: the app's main window's, or those of the window the browser has to itself */
export type BrowserWindow = 'main' | 'popout';

export type BrowserSettings = Held<typeof settings>;
