import { defineFeature } from '@apackdev/sdk/define';
import { browserCommands } from './be/commands.ts';
import { findPages } from './be/find.ts';
import { browserViews } from './be/views.ts';
import { BrowserBookmark, BrowserGroup, BrowserTab, BrowserVisit } from './entities.ts';
import { settings } from './settings.ts';
import type { ScreenTask } from './tasks.ts';

/** Has the screen do something, once it is drawn */
const does = (task: ScreenTask) => ({ type: 'TASK.DO', task });

export const browser = defineFeature({
  description: 'Browse web pages and manage tabs and bookmarks.',
  entities: { BrowserTab, BrowserGroup, BrowserBookmark, BrowserVisit },
  settings,
  views: browserViews,
  commands: browserCommands,
  search: findPages,
  surface: {
    label: 'Browser',
    icon: 'Globe',
    defaultVisible: false,
    isPinned: false,
    state: './fe/state.ts',
    canvas: './fe/canvas.vue',
    palette: [
      { id: 'new-tab', title: 'New tab', shortcut: 'cmd+t', event: { type: 'OPEN' } },
      // Without a tab its keys are left to the window: a popout closes by them
      { id: 'close-tab', title: 'Close tab', shortcut: 'cmd+w', when: 'active', repeats: true, event: does('close') },
      { id: 'address', title: 'Go to an address', shortcut: 'cmd+l', when: 'active', event: does('address') },
      { id: 'find', title: 'Find in page', shortcut: 'cmd+f', when: 'active', event: does('find') },
      { id: 'reload', title: 'Reload the page', shortcut: 'cmd+r', when: 'active', event: does('reload') },
      { id: 'bookmark', title: 'Bookmark the page, or remove its bookmark', shortcut: 'cmd+d', when: 'active', event: does('bookmark') },
      { id: 'open-outside', title: 'Open the page in your browser', when: 'active', event: does('open-outside') },
      { id: 'developer-tools', title: 'Developer tools of the page', when: 'active', event: does('developer-tools') },
      { id: 'clear-data', title: 'Clear browsing data', event: does('clear-data') },
    ],
  },
  designation: 'browser',
});
